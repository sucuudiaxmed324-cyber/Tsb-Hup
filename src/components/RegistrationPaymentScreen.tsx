import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ImagePlus,
  Info,
  Loader2,
  Lock,
  LogOut,
  PhoneCall,
  RefreshCw,
  ScanLine,
  Smartphone,
} from 'lucide-react';
import {
  completeSignupWithVerifiedPayment,
  fetchUserProfile,
  formatAuthError,
  markRegistrationPaid,
  REGISTRATION_PAYMENT_AMOUNT,
  REGISTRATION_PAYMENT_RECIPIENT,
  type PendingSignupDraft,
  type RegistrationPaymentProof,
  type UserProfileData,
} from '../lib/firebase';
import {
  prepareScreenshotForScanAndProof,
  scanPaymentScreenshot,
  warmupPaymentOcrWorker,
} from '../lib/payment-screenshot-ocr';
import {
  isSmsSupportedPlatform,
  requestReadSmsWithGuard,
  SmsReaderNative,
} from '../lib/sms-native';
import { emitTspNotification } from '../lib/tsp-notification-events';
import { notifyTspActivity } from '../lib/tsp-notifications';
import { formatPlainNumber } from '../lib/tsp-offline';
import type { SimAccount } from '../lib/tsp-types';
import {
  dialUssdCode,
  isAndroidNative,
  listAndroidSims,
  type ClassifiedNativeError,
} from '../lib/ussd-native';
import {
  classifyRegistrationPaymentSms,
  FAIL_PATTERN_SOURCE,
  REGISTRATION_OK_PATTERN_SOURCE,
} from '../lib/ussd-sms-result';
import { SimPickerModal } from './SimPickerModal';
import { TspLogo } from './TspLogo';

const WATCH_TIMEOUT_MS = 180_000;

interface RegistrationPaymentScreenProps {
  pendingSignup?: PendingSignupDraft | null;
  existingUser?: User | null;
  initialName: string;
  registrationFeeSlsh?: number;
  onCompleted: (profile: UserProfileData, signedInUser: User) => void;
  onBackOrSignOut: () => Promise<void> | void;
}

type PaymentStatus = 'idle' | 'watching' | 'failed' | 'saving' | 'error';

export const RegistrationPaymentScreen: React.FC<RegistrationPaymentScreenProps> = ({
  pendingSignup,
  existingUser,
  initialName,
  registrationFeeSlsh,
  onCompleted,
  onBackOrSignOut,
}) => {
  const androidNative = isAndroidNative();
  const smsSupported = isSmsSupportedPlatform();
  const activeFee =
    typeof registrationFeeSlsh === 'number' &&
    Number.isFinite(registrationFeeSlsh) &&
    registrationFeeSlsh > 0
      ? Math.round(registrationFeeSlsh)
      : REGISTRATION_PAYMENT_AMOUNT;
  const paymentUssdCode = `*229*${REGISTRATION_PAYMENT_RECIPIENT}*${activeFee}#`;

  const [payerName, setPayerName] = useState(
    () => pendingSignup?.name || initialName || existingUser?.displayName || '',
  );
  const [status, setStatus] = useState<PaymentStatus>('idle');
  const [dialedCode, setDialedCode] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [lastSmsBody, setLastSmsBody] = useState<string | null>(null);
  const [verifiedProof, setVerifiedProof] = useState<RegistrationPaymentProof | null>(null);
  const [checkingInbox, setCheckingInbox] = useState(false);

  // Detected SMS confirmation (still requires screenshot upload before releasing account)
  const [detectedSmsProof, setDetectedSmsProof] = useState<{
    smsBody: string;
    txRef?: string;
  } | null>(null);

  // Mandatory screenshot upload & auto-scan state
  const [screenshotScanning, setScreenshotScanning] = useState(false);
  const [scanElapsedSec, setScanElapsedSec] = useState(0);
  const [screenshotPreviewUrl, setScreenshotPreviewUrl] = useState<string | null>(null);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);

  // Android SIM picker state
  const [sims, setSims] = useState<SimAccount[]>([]);
  const [simsLoading, setSimsLoading] = useState(false);
  const [simsError, setSimsError] = useState<ClassifiedNativeError | null>(null);
  const [selectedSimAccountId, setSelectedSimAccountId] = useState<string | null>(null);
  const [simPickerOpen, setSimPickerOpen] = useState(false);

  // Active SMS watcher refs (deduplicated by both ID and normalized body)
  const listenerRef = useRef<PluginListenerHandle | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const watchStartedAtRef = useRef<number>(0);
  const baselineIdRef = useRef<string | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const seenBodiesRef = useRef<Set<string>>(new Set());
  const completingRef = useRef(false);
  const mountedRef = useRef(true);

  const stopSmsWatchers = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (listenerRef.current) {
      void listenerRef.current.remove();
      listenerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    warmupPaymentOcrWorker();
    return () => {
      mountedRef.current = false;
      stopSmsWatchers();
    };
  }, [stopSmsWatchers]);

  const refreshSims = useCallback(async (): Promise<SimAccount[]> => {
    if (!androidNative) return [];
    setSimsLoading(true);
    setSimsError(null);
    const res = await listAndroidSims();
    if (!mountedRef.current) return res.sims;
    setSims(res.sims);
    setSimsError(res.error ?? null);
    setSimsLoading(false);

    setSelectedSimAccountId((prev) => {
      if (prev && !res.sims.some((s) => s.accountId === prev)) {
        return null;
      }
      if (!prev && res.sims.length === 1) {
        return res.sims[0].accountId;
      }
      return prev;
    });

    return res.sims;
  }, [androidNative]);

  useEffect(() => {
    if (androidNative) {
      void refreshSims();
    }
  }, [androidNative, refreshSims]);

  const selectedSimLabel = useMemo(() => {
    if (!selectedSimAccountId) return null;
    return sims.find((s) => s.accountId === selectedSimAccountId)?.label ?? null;
  }, [sims, selectedSimAccountId]);

  const persistVerifiedAccount = useCallback(
    async (proofToSave: RegistrationPaymentProof) => {
      if (completingRef.current) return;
      completingRef.current = true;
      setStatus('saving');
      setFeedbackError(null);

      const finalName =
        payerName.trim() ||
        pendingSignup?.name ||
        initialName ||
        existingUser?.displayName ||
        'TSP User';

      try {
        if (pendingSignup) {
          const { user, profile } = await completeSignupWithVerifiedPayment(
            pendingSignup,
            finalName,
            proofToSave,
            activeFee,
          );
          void notifyTspActivity(
            'Lacag-bixinta waa la xaqiijiyey',
            'Xogta waa la kaydiyey. Ku soo dhawoow TSP!',
            'success',
          );
          if (mountedRef.current) {
            onCompleted(profile, user);
          }
          return;
        }

        if (existingUser) {
          await markRegistrationPaid(existingUser.uid, finalName, proofToSave, activeFee);
          void notifyTspActivity(
            'Lacag-bixinta waa la xaqiijiyey',
            'Xogta waa la kaydiyey. Ku soo dhawoow TSP!',
            'success',
          );
          if (mountedRef.current) {
            onCompleted(
              {
                uid: existingUser.uid,
                name: finalName,
                email: existingUser.email || '',
                role: 'user',
                is_admin: false,
                email_verified: existingUser.emailVerified,
                registration_paid: true,
                registration_payer_name: finalName,
                registration_payment_sms: proofToSave.smsBody,
                registration_payment_tx_ref: proofToSave.txRef,
                registration_verification_method:
                  proofToSave.verificationMethod ?? 'screenshot',
                registration_payment_screenshot: proofToSave.screenshotDataUrl,
                payment_review_status: 'pending',
              },
              existingUser,
            );
          }
        }
      } catch (err) {
        completingRef.current = false;
        if (mountedRef.current) {
          setStatus('error');
          setFeedbackError(formatAuthError(err));
        }
      }
    },
    [activeFee, existingUser, initialName, onCompleted, payerName, pendingSignup],
  );

  const completePaymentFromSms = useCallback(
    async (proof: RegistrationPaymentProof) => {
      if (completingRef.current) return;
      stopSmsWatchers();
      setLastSmsBody(proof.smsBody);
      setVerifiedProof(proof);
      await persistVerifiedAccount(proof);
    },
    [persistVerifiedAccount, stopSmsWatchers],
  );

  const handleCandidateSms = useCallback(
    async (body: string, msgId?: string): Promise<'handled' | 'ignored'> => {
      const normalized = body.trim().replace(/\s+/g, ' ');
      if (!normalized || completingRef.current || verifiedProof) return 'ignored';

      if (msgId && seenIdsRef.current.has(msgId)) return 'ignored';
      if (seenBodiesRef.current.has(normalized)) return 'ignored';

      if (msgId) seenIdsRef.current.add(msgId);
      seenBodiesRef.current.add(normalized);

      const classified = classifyRegistrationPaymentSms(body, activeFee);
      if (classified.status === 'unrelated') {
        return 'ignored';
      }

      if (classified.status === 'success') {
        stopSmsWatchers();
        if (mountedRef.current) {
          setDetectedSmsProof({
            smsBody: classified.body,
            txRef: classified.txRef,
          });
          setLastSmsBody(null);
          setFeedbackError(null);
          setStatus('idle');
        }
        void notifyTspActivity(
          'Fariinta SMS-ka Waa La Helay',
          'Tallaabada ugu dambaysa: fadlan soo geli sawirka fariinta (Screenshot) si toos loogu baadho oo akoonkaaga loo furo.',
          'success',
        );
        return 'handled';
      }

      if (classified.status === 'failed') {
        stopSmsWatchers();
        if (mountedRef.current) {
          setStatus('failed');
          setLastSmsBody(classified.body);
          setFeedbackError(
            'Lacag-bixintu ma fulin (waxaa dhici karta in hadhaagu kugu filnayn ama PIN-ku khaldanaa). Fadlan hubi kadib mar kale isku day.',
          );
        }
        emitTspNotification(classified.title, classified.body, 'error');
        return 'handled';
      }

      // Another financial SMS that did not confirm the registration transfer
      if (mountedRef.current) {
        setLastSmsBody(classified.body);
        setFeedbackError(
          `Lacag-bixinta diiwaangelinta weli lama xaqiijin. Hubi inaad ${formatPlainNumber(activeFee)} SLSH si sax ah u dirtay adigoo raacaya tilmaanta sare.`,
        );
      }
      return 'ignored';
    },
    [activeFee, completePaymentFromSms, stopSmsWatchers, verifiedProof],
  );

  const scanRecentInbox = useCallback(async (): Promise<boolean> => {
    if (!smsSupported || completingRef.current || verifiedProof) return false;
    try {
      const res = await SmsReaderNative.getInbox({ limit: 8 });
      const messages = res.messages ?? [];
      const sinceMs = Math.max(0, watchStartedAtRef.current - 5_000);
      const baselineNum = baselineIdRef.current ? Number(baselineIdRef.current) : NaN;

      for (const msg of messages) {
        const msgId = String(msg.id ?? '');
        const msgNum = Number(msgId);
        const isNewerById =
          baselineIdRef.current !== null &&
          (!Number.isNaN(baselineNum) && !Number.isNaN(msgNum)
            ? msgNum > baselineNum
            : msgId !== baselineIdRef.current);
        const isNewerByDate = Number(msg.date ?? 0) >= sinceMs;

        if ((isNewerById || (baselineIdRef.current === null && isNewerByDate)) && msg.body) {
          const outcome = await handleCandidateSms(msg.body, msgId);
          if (outcome === 'handled') {
            return true;
          }
        }
      }
    } catch {
      // Ignore transient inbox read errors during background return
    }
    return false;
  }, [handleCandidateSms, smsSupported, verifiedProof]);

  const startNativeWatchReply = useCallback(async () => {
    if (!smsSupported) return;
    try {
      await SmsReaderNative.watchReply({
        timeoutMs: WATCH_TIMEOUT_MS,
        failPattern: FAIL_PATTERN_SOURCE,
        okPattern: REGISTRATION_OK_PATTERN_SOURCE,
        failTitle: 'Lacag-bixintu ma fulin',
        okTitle: 'Lacag-bixinta waa la xaqiijiyey',
        unknownTitle: 'Fariinta Lacag-Bixinta',
      });
    } catch {
      // JS poller handles fallback
    }
  }, [smsSupported]);

  const prepareAndStartPaymentSmsWatch = useCallback(async () => {
    if (!smsSupported) return;
    stopSmsWatchers();
    completingRef.current = false;
    seenIdsRef.current.clear();
    seenBodiesRef.current.clear();

    const granted = await requestReadSmsWithGuard(15_000);
    if (!granted) {
      if (mountedRef.current) {
        setFeedbackError(
          'Oggolaanshaha SMS-ka (READ_SMS) ayaa loo baahan yahay si app-ku u xaqiijiyo lacag-bixinta.',
        );
      }
      return;
    }

    watchStartedAtRef.current = Date.now();
    try {
      const initial = await SmsReaderNative.getInbox({ limit: 5 });
      const latest = initial.messages?.[0];
      baselineIdRef.current = latest ? String(latest.id) : null;
    } catch {
      baselineIdRef.current = null;
    }

    try {
      listenerRef.current = await SmsReaderNative.addListener('ussdReply', (event) => {
        void (async () => {
          const outcome = await handleCandidateSms(event.body || '', event.id);
          if (outcome === 'ignored' && !completingRef.current && mountedRef.current) {
            void startNativeWatchReply();
          }
        })();
      });
      await startNativeWatchReply();
    } catch {
      // JS polling handles watching below
    }

    const startedAt = Date.now();
    pollTimerRef.current = window.setInterval(() => {
      if (Date.now() - startedAt >= WATCH_TIMEOUT_MS || completingRef.current) {
        stopSmsWatchers();
        return;
      }
      void scanRecentInbox();
    }, 3500);
  }, [handleCandidateSms, scanRecentInbox, smsSupported, startNativeWatchReply, stopSmsWatchers]);

  useEffect(() => {
    if (status !== 'watching' || !smsSupported) return;
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void scanRecentInbox();
      }
    };
    const onFocus = () => {
      void scanRecentInbox();
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onFocus);
    };
  }, [scanRecentInbox, smsSupported, status]);

  const handleManualInboxCheck = async () => {
    if (checkingInbox) return;
    setCheckingInbox(true);
    setFeedbackError(null);
    let handled = false;
    if (smsSupported) {
      handled = await scanRecentInbox();
    }
    if (!handled && existingUser) {
      try {
        const refreshed = await fetchUserProfile(existingUser);
        if (refreshed.registration_paid && mountedRef.current) {
          void notifyTspActivity(
            'Akoonka waa la fasaxay',
            'Xogta waa la kaydiyey. Ku soo dhawoow TSP!',
            'success',
          );
          onCompleted(refreshed, existingUser);
          return;
        }
      } catch {
        // Ignore transient profile check failure
      }
    }
    if (!handled && mountedRef.current && !completingRef.current) {
      setFeedbackError(
        'Fariinta SMS-ka toos looma helin. Fadlan hoos ka soo geli sawirka fariinta lacag-bixinta (Screenshot) si toos loogu baadho.',
      );
    }
    if (mountedRef.current) {
      setCheckingInbox(false);
    }
  };

  const handleScreenshotSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || screenshotScanning || completingRef.current || verifiedProof) return;

    setScreenshotError(null);
    setFeedbackError(null);
    setScreenshotScanning(true);
    setScanElapsedSec(0);

    const startedAt = Date.now();
    const tickTimer = window.setInterval(() => {
      if (mountedRef.current) {
        setScanElapsedSec(Math.min(10, Math.floor((Date.now() - startedAt) / 1000)));
      }
    }, 300);

    let hardStopTimer: number | null = null;
    let savedProofDataUrl: string | null = null;
    try {
      const prepared = await prepareScreenshotForScanAndProof(file);
      if (!mountedRef.current) return;
      savedProofDataUrl = prepared.proofDataUrl;
      setScreenshotPreviewUrl(prepared.proofDataUrl);

      const scanRes = await Promise.race([
        scanPaymentScreenshot(prepared, activeFee),
        new Promise<never>((_, reject) => {
          hardStopTimer = window.setTimeout(
            () => reject(new Error('OCR_TIMEOUT')),
            10_000,
          );
        }),
      ]);
      if (!mountedRef.current) return;

      if (scanRes.matched && scanRes.smsBody) {
        await completePaymentFromSms({
          smsBody: detectedSmsProof?.smsBody || scanRes.smsBody,
          txRef: detectedSmsProof?.txRef || scanRes.txRef,
          verificationMethod: detectedSmsProof ? 'sms_and_screenshot' : 'screenshot',
          screenshotDataUrl: prepared.proofDataUrl,
        });
        return;
      }

      if (detectedSmsProof) {
        await completePaymentFromSms({
          smsBody: detectedSmsProof.smsBody,
          txRef: detectedSmsProof.txRef,
          verificationMethod: 'sms_and_screenshot',
          screenshotDataUrl: prepared.proofDataUrl,
        });
        return;
      }

      setScreenshotError(
        `Sawirkan lagama helin fariin xaqiijinaysa lacag-bixinta (${formatPlainNumber(activeFee)} SLSH). User aan sawirkiisa si toos ah loo xaqiijin lama soo deynayo. Fadlan soo geli sawir cad oo muujinaya fariinta lacag-dirista.`,
      );
    } catch (err) {
      console.error('[TSP OCR] Screenshot verification error:', err);
      const errMsg = err instanceof Error ? err.message : '';
      if (detectedSmsProof && savedProofDataUrl && errMsg !== 'Sawirka lama furi karin.') {
        await completePaymentFromSms({
          smsBody: detectedSmsProof.smsBody,
          txRef: detectedSmsProof.txRef,
          verificationMethod: 'sms_and_screenshot',
          screenshotDataUrl: savedProofDataUrl,
        });
        return;
      }
      if (mountedRef.current) {
        if (errMsg === 'Sawirka lama furi karin.') {
          setScreenshotError('Sawirka lama furi karin. Fadlan dooro sawir kale oo PNG ama JPG ah.');
        } else if (errMsg === 'OCR_TIMEOUT') {
          setScreenshotError(
            'Baadhista sawirku way ka daahday 10 ilbiriqsi. Fadlan mar kale taabo badhanka si degdeg loogu baadho.',
          );
        } else {
          setScreenshotError(
            'Qalabka baadhista sawirku si ku-meel-gaadh ah ayuu u fashilmay. Fadlan hubi internet-ka oo mar kale isku day.',
          );
        }
      }
    } finally {
      window.clearInterval(tickTimer);
      if (hardStopTimer !== null) {
        window.clearTimeout(hardStopTimer);
      }
      if (mountedRef.current) {
        setScreenshotScanning(false);
        setScanElapsedSec(0);
      }
    }
  };

  const triggerPaymentDial = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (verifiedProof) {
      await persistVerifiedAccount(verifiedProof);
      return;
    }

    setFeedbackError(null);
    setLastSmsBody(null);

    if (!payerName.trim()) {
      setFeedbackError('Fadlan geli magacaaga ka hor intaadan dirin lacagta.');
      return;
    }

    let targetAccountId = selectedSimAccountId ?? undefined;
    if (androidNative) {
      let currentSims = sims;
      if (simsLoading || currentSims.length === 0) {
        currentSims = await refreshSims();
      }
      if (currentSims.length >= 2 && !targetAccountId) {
        setFeedbackError('Waxaa la helay laba SIM. Fadlan dooro SIM-ka aad lacagta ka dirayso.');
        setSimPickerOpen(true);
        return;
      }
      if (targetAccountId && !currentSims.some((s) => s.accountId === targetAccountId)) {
        setSelectedSimAccountId(null);
        setFeedbackError('SIM-kii la doortay lama heli karo. Fadlan dib u dooro SIM sax ah.');
        setSimPickerOpen(true);
        return;
      }
      if (!targetAccountId && currentSims.length === 1) {
        targetAccountId = currentSims[0].accountId;
        setSelectedSimAccountId(targetAccountId);
      }
    }

    setDialedCode(paymentUssdCode);
    setStatus('watching');

    if (smsSupported) {
      await prepareAndStartPaymentSmsWatch();
    }

    const dialRes = await dialUssdCode(paymentUssdCode, targetAccountId);
    if (!dialRes.ok && dialRes.error) {
      setFeedbackError(dialRes.error.message);
      setStatus('error');
      stopSmsWatchers();
    }
  };

  const displayEmail = pendingSignup?.email || existingUser?.email || '';

  return (
    <div className="mx-auto flex w-full max-w-md flex-col justify-center py-4 sm:py-6">
      <section className="tsp-card w-full p-5 sm:p-7">
        <div className="mb-5 flex flex-col items-center text-center">
          <TspLogo size="xl" />
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">
            Lacag-Bixinta Diiwaangelinta
          </h1>
          <p className="mt-1.5 max-w-xs text-sm text-[var(--tsp-text-muted)]">
            Hal mar keliya marka akoon cusub la samaynayo — {formatPlainNumber(activeFee)} SLSH.
          </p>
        </div>

        {/* Info Box: only how to send the money (never reveal internal SMS matching criteria) */}
        <div className="mb-5 rounded-2xl border border-[#063CA4]/25 bg-[#063CA4]/8 p-4 dark:border-[#12C9F3]/30 dark:bg-[#12C9F3]/10">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#063CA4] dark:text-[#12C9F3]" />
            <div className="space-y-1.5 text-xs leading-relaxed text-[var(--tsp-text)]">
              <div className="text-sm font-bold">Habka Lacag-Bixinta</div>
              <p>
                Marka aad taabato <strong>Send Money</strong>, kadib faahfaahinta waxaad gelisaa{' '}
                <strong className="rounded bg-[var(--tsp-card)] px-1.5 py-0.5 font-mono">0</strong>,
                kadib <strong>Send</strong> taabo, kadib <strong>PIN-kaaga (Binka)</strong> geli,
                kadib sidaas ku soo dir lacagta (<strong>{formatPlainNumber(activeFee)} SLSH</strong>).
              </p>
              <p className="text-[var(--tsp-text-muted)]">
                Marka lacagtu baxdo ee la xaqiijiyo, si toos ah ayaad gudaha app-ka u soo gelaysaa.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={(e) => void triggerPaymentDial(e)} className="space-y-4">
          <div>
            <label htmlFor="pay-name" className="mb-1.5 block text-sm font-bold">
              Magacaaga (Full Name)
            </label>
            <input
              id="pay-name"
              type="text"
              value={payerName}
              onChange={(e) => setPayerName(e.target.value)}
              placeholder="Geli magacaaga oo buuxa"
              className="tsp-input"
              disabled={status === 'saving' || Boolean(verifiedProof)}
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="pay-recipient" className="block text-sm font-bold">
                Lambarka Lacagta la Dirayo
              </label>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--tsp-text-muted)]">
                <Lock className="h-3 w-3" />
                Ma beddelmi karo
              </span>
            </div>
            <input
              id="pay-recipient"
              type="text"
              value={REGISTRATION_PAYMENT_RECIPIENT}
              readOnly
              aria-readonly="true"
              className="tsp-input cursor-not-allowed font-mono font-bold tracking-wider opacity-90 select-all"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="pay-amount" className="block text-sm font-bold">
                Lacagta (Shilling)
              </label>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--tsp-text-muted)]">
                <Lock className="h-3 w-3" />
                Ma beddelmi karo
              </span>
            </div>
            <input
              id="pay-amount"
              type="text"
              value={`${formatPlainNumber(activeFee)} SLSH`}
              readOnly
              aria-readonly="true"
              className="tsp-input cursor-not-allowed font-mono font-bold tabular-nums opacity-90"
            />
          </div>

          {androidNative && !verifiedProof && (
            <div>
              <div className="mb-1.5 block text-sm font-bold">SIM Card</div>
              <button
                type="button"
                onClick={() => {
                  setSimPickerOpen(true);
                  void refreshSims();
                }}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-4 text-sm font-medium hover:bg-[var(--tsp-surface-subtle)]"
              >
                <span className="flex items-center gap-2 truncate">
                  <Smartphone className="h-4 w-4 shrink-0 text-[#063CA4] dark:text-[#12C9F3]" />
                  <span className="truncate">
                    {simsLoading
                      ? 'SIM-yada waa la akhrinayaa...'
                      : selectedSimLabel || 'Dooro SIM-ka lacagta laga dirayo'}
                  </span>
                </span>
                <span className="text-xs font-semibold text-[#063CA4] dark:text-[#12C9F3] whitespace-nowrap">
                  Beddel
                </span>
              </button>
            </div>
          )}

          {verifiedProof && status === 'error' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#12A150]/40 bg-[#12A150]/10 px-3.5 py-3 text-xs font-medium text-[#12A150]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Lacag-bixintaada waa la xaqiijiyey! Taabo badhanka hoose si aad u dhammaystirto
                kaydinta akoonkaaga.
              </span>
            </div>
          )}

          {feedbackError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-3 text-sm text-[#E53935]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{feedbackError}</span>
            </div>
          )}

          {lastSmsBody && status !== 'saving' && (
            <div className="rounded-xl border border-[#E53935]/30 bg-[var(--tsp-surface-subtle)] p-3 text-xs">
              <div className="font-bold text-[#E53935]">Fariinta soo noqotay:</div>
              <div className="mt-1 whitespace-pre-wrap text-[var(--tsp-text)]">{lastSmsBody}</div>
            </div>
          )}

          <button
            type="submit"
            disabled={status === 'saving'}
            className="tsp-btn-primary flex w-full items-center justify-center gap-2 px-5 text-sm uppercase"
          >
            {status === 'saving' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : verifiedProof ? (
              <RefreshCw className="h-4 w-4" />
            ) : (
              <PhoneCall className="h-4 w-4" />
            )}
            <span>
              {status === 'saving'
                ? 'AKOONKA WAA LA KAYDINAYAA...'
                : verifiedProof
                  ? 'DHAMEYSTIR KAYDINTA AKOONKA'
                  : 'SEND MONEY'}
            </span>
          </button>
        </form>

        {dialedCode && !verifiedProof && (
          <div className="mt-5 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-4">
            <div className="text-xs text-[var(--tsp-text-muted)]">Generated USSD Code</div>
            <div className="mt-1 font-mono text-lg font-bold tabular-nums break-all">
              {dialedCode}
            </div>

            {status === 'watching' && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-[#063CA4]/25 bg-[var(--tsp-card)] px-3 py-2.5 text-xs font-medium text-[#063CA4] dark:border-[#12C9F3]/30 dark:text-[#12C9F3]">
                {smsSupported ? (
                  <>
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                    <span>Fadlan sug inta lacag-bixinta la hubinayo...</span>
                  </>
                ) : (
                  <>
                    <Info className="h-4 w-4 shrink-0" />
                    <span>
                      Web browser-ku ma xaqiijin karo fariinta lacag-bixinta. Fadlan ka fur TSP
                      Android APK-ga.
                    </span>
                  </>
                )}
              </div>
            )}

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={status === 'saving' || screenshotScanning}
                onClick={() => void triggerPaymentDial()}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#12A150] px-3 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
              >
                <PhoneCall className="h-4 w-4" />
                Ku celi Wicitaanka
              </button>

              {smsSupported && (
                <button
                  type="button"
                  disabled={checkingInbox || status === 'saving' || screenshotScanning}
                  onClick={() => void handleManualInboxCheck()}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3 text-xs font-semibold text-[var(--tsp-text)] hover:opacity-90 disabled:opacity-50"
                >
                  <RefreshCw className={`h-4 w-4 ${checkingInbox ? 'animate-spin' : ''}`} />
                  Hubi Lacag-Bixinta
                </button>
              )}
            </div>

            {!detectedSmsProof && (
              <p className="mt-2.5 text-[11px] font-medium text-[var(--tsp-text-muted)]">
                Marka aad lacagta dirto, fadlan hoos ku soo geli sawirka fariinta lacag-bixinta (waa khasab xitaa haddii app-ku fariinta helay).
              </p>
            )}
          </div>
        )}

        {/* Green confirmation when SMS arrived automatically — user still MUST upload screenshot */}
        {detectedSmsProof && !verifiedProof && (
          <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#12A150]/40 bg-[#12A150]/10 p-3.5 text-xs text-[#12A150]">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="space-y-1">
              <div className="font-extrabold">Fariinta SMS-ka Waa La Helay!</div>
              <p className="leading-relaxed text-[var(--tsp-text)]">
                Si akoonkaagu si toos ah ugu furmo Maamulkuna u hayo caddayntaada, fadlan hoos ka soo geli <strong>sawirka fariinta lacag-bixinta (Screenshot)</strong>.
              </p>
            </div>
          </div>
        )}

        {/* Mandatory Screenshot Upload & Auto-Scan Form (ALWAYS required for every registration) */}
        {!verifiedProof && (
          <div className="mt-4 rounded-2xl border border-[#063CA4]/35 bg-[#063CA4]/6 p-4 space-y-3 dark:border-[#12C9F3]/40 dark:bg-[#12C9F3]/10">
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#063CA4]/15 text-[#063CA4] dark:bg-[#12C9F3]/20 dark:text-[#12C9F3]">
                <ScanLine className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-extrabold">
                  Tallaabada 2 (Khasab): Soo Geli Sawirka Lacagta
                </h2>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--tsp-text-muted)]">
                  Xitaa haddii fariinta SMS-ku soo dhacday, qof kasta waa inuu soo geliyaa sawirka fariinta lacag-dirista. Marka aad doorato sawirka, app-ku si toos ah ayuu u baadhayaa oo akoonka u furayaa; sawirkiina Maamulka ayaa dib u eegaya.
                </p>
              </div>
            </div>

            <input
              ref={screenshotInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleScreenshotSelected(e)}
              className="hidden"
            />

            {screenshotPreviewUrl && (
              <div className="overflow-hidden rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-card)]">
                <img
                  src={screenshotPreviewUrl}
                  alt="Sawirka lacag-bixinta"
                  className="max-h-52 w-full object-contain bg-black/5"
                />
              </div>
            )}

            {screenshotScanning && (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-[#063CA4]/30 bg-[var(--tsp-card)] px-3.5 py-3 text-xs font-bold text-[#063CA4] dark:border-[#12C9F3]/30 dark:text-[#12C9F3]">
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span>
                  Sawirka waa la baadhayaa... ({Math.max(1, scanElapsedSec)}s / 10s)
                </span>
              </div>
            )}

            {screenshotError && (
              <div className="flex items-start gap-2 rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3 py-2.5 text-xs text-[#E53935]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{screenshotError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={screenshotScanning || status === 'saving'}
              onClick={() => screenshotInputRef.current?.click()}
              className="tsp-btn-primary flex w-full items-center justify-center gap-2 px-4 text-xs uppercase disabled:opacity-50"
            >
              {screenshotScanning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ImagePlus className="h-4 w-4" />
              )}
              <span>
                {screenshotScanning
                  ? 'Waa la baadhayaa...'
                  : screenshotPreviewUrl
                    ? 'SOO GELI SAWIR KALE'
                    : 'SOO GELI SAWIRKA LACAG-BIXINTA'}
              </span>
            </button>
          </div>
        )}

        <div className="mt-4 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-3 text-center space-y-2">
          <p className="text-[11px] leading-relaxed text-[var(--tsp-text-muted)]">
            Haddii aad caqabad kala kulanto soo gelinta sawirka, la xidhiidh Maamulka adigoo u sheegaya email-kaaga (<strong className="text-[var(--tsp-text)]">{displayEmail}</strong>).
          </p>
          {existingUser && !verifiedProof && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={checkingInbox || status === 'saving'}
                onClick={() => void handleManualInboxCheck()}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3.5 text-xs font-semibold text-[var(--tsp-text)] hover:opacity-90 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingInbox ? 'animate-spin' : ''}`} />
                <span>Hubi Fasaxa Maamulka</span>
              </button>
            </div>
          )}
        </div>

        <div className="mt-5 border-t border-[var(--tsp-border)] pt-4 text-center">
          <button
            type="button"
            disabled={status === 'saving'}
            onClick={() => void onBackOrSignOut()}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--tsp-text-muted)] hover:text-[#E53935] disabled:opacity-50"
          >
            {pendingSignup ? (
              <>
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Ku noqo foomka diiwaangelinta ({displayEmail})</span>
              </>
            ) : (
              <>
                <LogOut className="h-3.5 w-3.5" />
                <span>Ka bax ama beddel akoonka ({displayEmail})</span>
              </>
            )}
          </button>
        </div>
      </section>

      <SimPickerModal
        open={simPickerOpen}
        onClose={() => setSimPickerOpen(false)}
        sims={sims}
        selectedAccountId={selectedSimAccountId}
        loading={simsLoading}
        error={simsError}
        onRefresh={() => void refreshSims()}
        onSelect={(sim) => {
          setSelectedSimAccountId(sim.accountId);
          setSimPickerOpen(false);
          setFeedbackError(null);
        }}
      />
    </div>
  );
};
