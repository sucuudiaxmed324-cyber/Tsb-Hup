import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Info,
  Loader2,
  Lock,
  LogOut,
  PhoneCall,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import {
  completeSignupWithVerifiedPayment,
  formatAuthError,
  markRegistrationPaid,
  REGISTRATION_PAYMENT_AMOUNT,
  REGISTRATION_PAYMENT_RECIPIENT,
  type PendingSignupDraft,
  type RegistrationPaymentProof,
  type UserProfileData,
} from '../lib/firebase';
import {
  isSmsSupportedPlatform,
  requestReadSmsWithGuard,
  SmsReaderNative,
} from '../lib/sms-native';
import { notifyTspActivity } from '../lib/tsp-notifications';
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

const PAYMENT_USSD_CODE = `*229*${REGISTRATION_PAYMENT_RECIPIENT}*${REGISTRATION_PAYMENT_AMOUNT}#`;
const WATCH_TIMEOUT_MS = 180_000;

interface RegistrationPaymentScreenProps {
  pendingSignup?: PendingSignupDraft | null;
  existingUser?: User | null;
  initialName: string;
  onCompleted: (profile: UserProfileData, signedInUser: User) => void;
  onBackOrSignOut: () => Promise<void> | void;
}

type PaymentStatus = 'idle' | 'watching' | 'failed' | 'saving' | 'error';

export const RegistrationPaymentScreen: React.FC<RegistrationPaymentScreenProps> = ({
  pendingSignup,
  existingUser,
  initialName,
  onCompleted,
  onBackOrSignOut,
}) => {
  const androidNative = isAndroidNative();
  const smsSupported = isSmsSupportedPlatform();

  const [payerName, setPayerName] = useState(
    () => pendingSignup?.name || initialName || existingUser?.displayName || '',
  );
  const [status, setStatus] = useState<PaymentStatus>('idle');
  const [dialedCode, setDialedCode] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [lastSmsBody, setLastSmsBody] = useState<string | null>(null);
  const [verifiedProof, setVerifiedProof] = useState<RegistrationPaymentProof | null>(null);
  const [checkingInbox, setCheckingInbox] = useState(false);

  // Android SIM picker state
  const [sims, setSims] = useState<SimAccount[]>([]);
  const [simsLoading, setSimsLoading] = useState(false);
  const [simsError, setSimsError] = useState<ClassifiedNativeError | null>(null);
  const [selectedSimAccountId, setSelectedSimAccountId] = useState<string | null>(null);
  const [simPickerOpen, setSimPickerOpen] = useState(false);

  // Active SMS watcher refs
  const listenerRef = useRef<PluginListenerHandle | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const watchStartedAtRef = useRef<number>(0);
  const baselineIdRef = useRef<string | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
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
          );
          void notifyTspActivity(
            'Lacag-bixinta waa la xaqiijiyey',
            'Akoonkaaga waa la abuuray, fariinta Cabdifaatax Axmed Cismaan (4,000 SLSH) waa la kaydiyey.',
            'success',
          );
          if (mountedRef.current) {
            onCompleted(profile, user);
          }
          return;
        }

        if (existingUser) {
          await markRegistrationPaid(existingUser.uid, finalName, proofToSave);
          void notifyTspActivity(
            'Lacag-bixinta waa la xaqiijiyey',
            'Fariinta lacag-bixinta Cabdifaatax Axmed Cismaan (4,000 SLSH) waa la kaydiyey.',
            'success',
          );
          if (mountedRef.current) {
            onCompleted(
              {
                uid: existingUser.uid,
                name: finalName,
                email: existingUser.email || '',
                registration_paid: true,
                registration_payer_name: finalName,
                registration_payment_sms: proofToSave.smsBody,
                registration_payment_tx_ref: proofToSave.txRef,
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
    [existingUser, initialName, onCompleted, payerName, pendingSignup],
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
      if (!body.trim() || completingRef.current || verifiedProof) return 'ignored';
      if (msgId) {
        if (seenIdsRef.current.has(msgId)) return 'ignored';
        seenIdsRef.current.add(msgId);
      }

      const classified = classifyRegistrationPaymentSms(body);
      if (classified.status === 'unrelated') {
        return 'ignored';
      }

      if (classified.status === 'success') {
        await completePaymentFromSms({
          smsBody: classified.body,
          txRef: classified.txRef,
        });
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
        void notifyTspActivity(classified.title, classified.body, 'error');
        return 'handled';
      }

      // Received another financial SMS that is NOT a 4,000 SLSH deposit to Cabdifaatax Axmed Cismaan (511...)
      if (mountedRef.current) {
        setLastSmsBody(classified.body);
        setFeedbackError(
          'Fariintan lama aqbalin: waa in fariinta lacag-bixintu ay leedahay "ku shubtay Bank account: CABDIFAATAX AXMED CISMAAN" (511...) iyo SLSH4000.',
        );
      }
      return 'ignored';
    },
    [completePaymentFromSms, stopSmsWatchers, verifiedProof],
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

    const granted = await requestReadSmsWithGuard(15_000);
    if (!granted) {
      if (mountedRef.current) {
        setFeedbackError(
          'Oggolaanshaha SMS-ka (READ_SMS) ayaa loo baahan yahay si app-ku si toos ah u hubiyo fariinta lacag-bixinta.',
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
          const outcome = await handleCandidateSms(event.body || '');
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
    if (!smsSupported || checkingInbox) return;
    setCheckingInbox(true);
    setFeedbackError(null);
    const handled = await scanRecentInbox();
    if (!handled && mountedRef.current && !completingRef.current) {
      setFeedbackError(
        'Weli lama helin fariinta ZAAD ee "ku shubtay Bank account: CABDIFAATAX AXMED CISMAAN" (511...) iyo SLSH4000. Haddii aad hadda dirtay, sug ilbiriqsiyo kadib mar kale taabo Hubi SMS-ka Hadda.',
      );
    }
    if (mountedRef.current) {
      setCheckingInbox(false);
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

    setDialedCode(PAYMENT_USSD_CODE);
    setStatus('watching');

    if (smsSupported) {
      await prepareAndStartPaymentSmsWatch();
    }

    const dialRes = await dialUssdCode(PAYMENT_USSD_CODE, targetAccountId);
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
            Hal mar keliya marka akoon cusub la samaynayo — 4,000 SLSH.
          </p>
        </div>

        {/* Info Box explaining exact payment steps */}
        <div className="mb-5 rounded-2xl border border-[#063CA4]/25 bg-[#063CA4]/8 p-4 dark:border-[#12C9F3]/30 dark:bg-[#12C9F3]/10">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#063CA4] dark:text-[#12C9F3]" />
            <div className="space-y-1.5 text-xs leading-relaxed text-[var(--tsp-text)]">
              <div className="text-sm font-bold">Habka Lacag-Bixinta</div>
              <p>
                Marka aad taabato <strong>Send Money</strong>, kadib faahfaahinta waxaad gelisaa{' '}
                <strong className="rounded bg-[var(--tsp-card)] px-1.5 py-0.5 font-mono">0</strong>,
                kadib <strong>Send</strong> taabo, kadib <strong>PIN-kaaga (Binka)</strong> geli,
                kadib sidaas ku soo dir lacagta (<strong>4,000 SLSH</strong>).
              </p>
              <p className="text-[var(--tsp-text-muted)]">
                App-ku wuxuu kaliya ku fasaxayaa marka fariinta ZAAD ee{' '}
                <strong>CABDIFAATAX AXMED CISMAAN (511...) — SLSH4000</strong> ay soo dhacdo,
                fariintaasna si toos ah ayaa loogu kaydinayaa Database-ka.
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
              value={`${REGISTRATION_PAYMENT_AMOUNT} SLSH`}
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
                Fariinta lacag-bixinta Cabdifaatax Axmed Cismaan (4,000 SLSH) waa la xaqiijiyey!
                Taabo badhanka hoose marka internet-ku diyaar yahay si xogta loo kaydiyo.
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
              <div className="font-bold text-[#E53935]">Fariinta SMS-ka ee la arkay:</div>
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
                    <span>
                      Marka aad PIN-ka geliso, app-ku si toos ah ayuu u sugayaa fariinta
                      CABDIFAATAX AXMED CISMAAN (511...) / SLSH4000...
                    </span>
                  </>
                ) : (
                  <>
                    <Info className="h-4 w-4 shrink-0" />
                    <span>
                      Web browser-ku ma akhriyi karo SMS-ka. Fadlan ka fur TSP Android APK-ga si uu
                      si toos ah u hubiyo fariinta lacag-bixinta.
                    </span>
                  </>
                )}
              </div>
            )}

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={status === 'saving'}
                onClick={() => void triggerPaymentDial()}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#12A150] px-3 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
              >
                <PhoneCall className="h-4 w-4" />
                Ku celi Wicitaanka
              </button>

              {smsSupported && (
                <button
                  type="button"
                  disabled={checkingInbox || status === 'saving'}
                  onClick={() => void handleManualInboxCheck()}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3 text-xs font-semibold text-[var(--tsp-text)] hover:opacity-90 disabled:opacity-50"
                >
                  <RefreshCw className={`h-4 w-4 ${checkingInbox ? 'animate-spin' : ''}`} />
                  Hubi SMS-ka Hadda
                </button>
              )}
            </div>
          </div>
        )}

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
