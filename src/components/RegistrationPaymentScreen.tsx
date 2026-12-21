import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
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
  recordPaymentFailureAttempt,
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
import { notifyTspActivity } from '../lib/tsp-notifications';
import { formatPlainNumber } from '../lib/tsp-offline';
import type { SimAccount } from '../lib/tsp-types';
import {
  dialUssdCode,
  isAndroidNative,
  listAndroidSims,
  type ClassifiedNativeError,
} from '../lib/ussd-native';
import { PaymentSuccessModal } from './PaymentSuccessModal';
import { SimPickerModal } from './SimPickerModal';
import { TspLogo } from './TspLogo';

interface RegistrationPaymentScreenProps {
  pendingSignup?: PendingSignupDraft | null;
  existingUser?: User | null;
  initialName: string;
  registrationFeeSlsh?: number;
  onCompleted: (profile: UserProfileData, signedInUser: User) => void;
  onBackOrSignOut: () => Promise<void> | void;
}

interface CompletedReceiptState {
  profile: UserProfileData;
  signedInUser: User;
  payerName: string;
  senderPhone: string;
  amountSlsh: number;
  txDateText?: string;
  txRef?: string;
}

function getTodayIsoEAT(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Mogadishu',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export const RegistrationPaymentScreen: React.FC<RegistrationPaymentScreenProps> = ({
  pendingSignup,
  existingUser,
  initialName,
  registrationFeeSlsh,
  onCompleted,
  onBackOrSignOut,
}) => {
  const androidNative = isAndroidNative();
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
  const [payerPhone, setPayerPhone] = useState('');
  const [dialedOnce, setDialedOnce] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [checkingApproval, setCheckingApproval] = useState(false);

  // Screenshot upload & fast (~5s) verification state
  const [screenshotScanning, setScreenshotScanning] = useState(false);
  const [scanElapsedSec, setScanElapsedSec] = useState(0);
  const [screenshotPreviewUrl, setScreenshotPreviewUrl] = useState<string | null>(null);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);
  const [pendingRetryProof, setPendingRetryProof] = useState<{
    proof: RegistrationPaymentProof;
    txDateText?: string;
  } | null>(null);
  const [completedReceipt, setCompletedReceipt] = useState<CompletedReceiptState | null>(null);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);

  // Android SIM picker state
  const [sims, setSims] = useState<SimAccount[]>([]);
  const [simsLoading, setSimsLoading] = useState(false);
  const [simsError, setSimsError] = useState<ClassifiedNativeError | null>(null);
  const [selectedSimAccountId, setSelectedSimAccountId] = useState<string | null>(null);
  const [simPickerOpen, setSimPickerOpen] = useState(false);

  const completingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    warmupPaymentOcrWorker();
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

  const cleanPhoneDigits = payerPhone.replace(/\D/g, '');
  const isIdentityReady = payerName.trim().length >= 2 && cleanPhoneDigits.length >= 6;

  const persistVerifiedAccount = useCallback(
    async (proofToSave: RegistrationPaymentProof, txDateText?: string) => {
      if (completingRef.current) return;
      completingRef.current = true;
      setSaving(true);
      setFeedbackError(null);
      setScreenshotError(null);

      const finalName =
        payerName.trim() ||
        pendingSignup?.name ||
        initialName ||
        existingUser?.displayName ||
        'TSP User';
      const finalPhone = payerPhone.trim();

      try {
        if (pendingSignup) {
          const { user, profile } = await completeSignupWithVerifiedPayment(
            pendingSignup,
            finalName,
            {
              ...proofToSave,
              payerPhone: finalPhone || proofToSave.payerPhone,
              txDateText: txDateText || proofToSave.txDateText,
            },
            activeFee,
          );
          void notifyTspActivity(
            'Lacag-bixinta waa la xaqiijiyey',
            'Xogta waa la kaydiyey. Ku soo dhawoow TSP!',
            'success',
          );
          if (mountedRef.current) {
            setPendingRetryProof(null);
            setCompletedReceipt({
              profile,
              signedInUser: user,
              payerName: finalName,
              senderPhone: finalPhone,
              amountSlsh: activeFee,
              txDateText: txDateText || proofToSave.txDateText,
              txRef: proofToSave.txRef,
            });
          }
          return;
        }

        if (existingUser) {
          const enrichedProof: RegistrationPaymentProof = {
            ...proofToSave,
            payerPhone: finalPhone || proofToSave.payerPhone,
            txDateText: txDateText || proofToSave.txDateText,
          };
          await markRegistrationPaid(existingUser.uid, finalName, enrichedProof, activeFee);
          void notifyTspActivity(
            'Lacag-bixinta waa la xaqiijiyey',
            'Xogta waa la kaydiyey. Ku soo dhawoow TSP!',
            'success',
          );
          if (mountedRef.current) {
            setPendingRetryProof(null);
            setCompletedReceipt({
              profile: {
                uid: existingUser.uid,
                name: finalName,
                email: existingUser.email || '',
                role: 'user',
                is_admin: false,
                email_verified: existingUser.emailVerified,
                registration_paid: true,
                registration_payer_name: finalName,
                registration_payer_phone: enrichedProof.payerPhone,
                registration_payment_amount: activeFee,
                registration_payment_sms: enrichedProof.smsBody,
                registration_payment_tx_ref: enrichedProof.txRef,
                registration_payment_date: enrichedProof.txDateText,
                registration_verification_method:
                  enrichedProof.verificationMethod ?? 'screenshot',
                registration_payment_screenshot: enrichedProof.screenshotDataUrl,
                payment_review_status: 'pending',
              },
              signedInUser: existingUser,
              payerName: finalName,
              senderPhone: finalPhone,
              amountSlsh: activeFee,
              txDateText: enrichedProof.txDateText,
              txRef: enrichedProof.txRef,
            });
          }
        }
      } catch (err) {
        completingRef.current = false;
        if (mountedRef.current) {
          setPendingRetryProof({ proof: proofToSave, txDateText });
          setFeedbackError(formatAuthError(err));
        }
      } finally {
        if (mountedRef.current) {
          setSaving(false);
        }
      }
    },
    [activeFee, existingUser, initialName, payerName, payerPhone, pendingSignup],
  );

  const handleManualApprovalCheck = async () => {
    if (checkingApproval || !existingUser) return;
    setCheckingApproval(true);
    setFeedbackError(null);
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
      if (mountedRef.current) {
        setFeedbackError(
          'Akoonkaaga weli lama fasaxin. Fadlan soo geli sawirka fariinta lacag-bixinta si degdeg loo xaqiijiyo.',
        );
      }
    } catch {
      if (mountedRef.current) {
        setFeedbackError('Xidhiidhku wuu go\'an yahay. Fadlan hubi internet-kaaga.');
      }
    } finally {
      if (mountedRef.current) {
        setCheckingApproval(false);
      }
    }
  };

  const logFailedAttemptIfSignedIn = (
    reason: string,
    screenshotDataUrl?: string,
    extractedText?: string,
  ) => {
    if (!existingUser) return;
    void recordPaymentFailureAttempt({
      uid: existingUser.uid,
      userName: payerName.trim() || existingUser.displayName || 'TSP User',
      userEmail: existingUser.email || '',
      senderPhone: payerPhone.trim() || undefined,
      expectedAmount: activeFee,
      failureReason: reason,
      extractedText,
      screenshotDataUrl,
    });
  };

  const handleScreenshotSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || screenshotScanning || saving || completingRef.current || completedReceipt) return;

    if (!payerName.trim()) {
      setFeedbackError('Fadlan marka hore geli magacaaga oo buuxa.');
      return;
    }
    if (cleanPhoneDigits.length < 6) {
      setFeedbackError('Fadlan marka hore geli lambarka aad lacagta ka dirtay.');
      return;
    }

    setScreenshotError(null);
    setFeedbackError(null);
    setPendingRetryProof(null);
    setScreenshotScanning(true);
    setScanElapsedSec(0);

    const startedAt = Date.now();
    const tickTimer = window.setInterval(() => {
      if (mountedRef.current) {
        setScanElapsedSec(Math.min(8, Math.floor((Date.now() - startedAt) / 1000)));
      }
    }, 250);

    let hardStopTimer: number | null = null;
    let savedProofDataUrl: string | undefined;

    try {
      const prepared = await prepareScreenshotForScanAndProof(file);
      if (!mountedRef.current) return;
      savedProofDataUrl = prepared.proofDataUrl;
      setScreenshotPreviewUrl(prepared.proofDataUrl);

      const scanRes = await Promise.race([
        scanPaymentScreenshot(prepared, activeFee, {
          expectedRecipient: REGISTRATION_PAYMENT_RECIPIENT,
          payerName: payerName.trim(),
          payerPhone: payerPhone.trim(),
          todayIso: getTodayIsoEAT(),
        }),
        new Promise<never>((_, reject) => {
          hardStopTimer = window.setTimeout(() => reject(new Error('SCAN_TIMEOUT')), 8_500);
        }),
      ]);
      if (!mountedRef.current) return;

      if (scanRes.matched && scanRes.smsBody) {
        await persistVerifiedAccount(
          {
            smsBody: scanRes.smsBody,
            txRef: scanRes.txRef,
            payerPhone: payerPhone.trim(),
            txDateText: scanRes.txDateText,
            verificationMethod: 'screenshot',
            screenshotDataUrl: prepared.proofDataUrl,
          },
          scanRes.txDateText,
        );
        return;
      }

      const failMsg =
        scanRes.failureReason?.trim() ||
        `Sawirkan ma xaqiijinayo lacag-bixinta saxda ah (${formatPlainNumber(activeFee)} SLSH) ee maanta. Fadlan soo geli sawir cad oo muujinaya fariinta lacag-dirista.`;
      setScreenshotError(failMsg);
      logFailedAttemptIfSignedIn(failMsg, prepared.proofDataUrl, scanRes.rawText);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : '';
      let displayErr =
        'Sawirka lama hubin karin hadda. Fadlan hubi internet-kaaga oo mar kale isku day.';
      if (errMsg === 'Sawirka lama furi karin.') {
        displayErr = 'Sawirka lama furi karin. Fadlan dooro sawir kale oo PNG ama JPG ah.';
      } else if (errMsg === 'SCAN_TIMEOUT') {
        displayErr =
          'Hubinta sawirku way ka daahday waqtigii loogu talagalay. Fadlan mar kale soo geli sawir cad.';
      }
      if (mountedRef.current) {
        setScreenshotError(displayErr);
      }
      logFailedAttemptIfSignedIn(displayErr, savedProofDataUrl);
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
    if (pendingRetryProof) {
      await persistVerifiedAccount(pendingRetryProof.proof, pendingRetryProof.txDateText);
      return;
    }

    setFeedbackError(null);

    if (!payerName.trim()) {
      setFeedbackError('Fadlan geli magacaaga ka hor intaadan dirin lacagta.');
      return;
    }
    if (cleanPhoneDigits.length < 6) {
      setFeedbackError('Fadlan geli lambarka taleefanka aad lacagta ka dirayso.');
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

    setDialedOnce(true);

    const dialRes = await dialUssdCode(paymentUssdCode, targetAccountId);
    if (!dialRes.ok && dialRes.error) {
      setFeedbackError(dialRes.error.message);
    }
  };

  const handleOpenUploadPicker = () => {
    setFeedbackError(null);
    if (!payerName.trim()) {
      setFeedbackError('Fadlan marka hore geli magacaaga oo buuxa.');
      return;
    }
    if (cleanPhoneDigits.length < 6) {
      setFeedbackError('Fadlan marka hore geli lambarka aad lacagta ka dirayso.');
      return;
    }
    screenshotInputRef.current?.click();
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

        {/* Step Guide */}
        <div className="mb-5 rounded-2xl border border-[#063CA4]/25 bg-[#063CA4]/8 p-4 dark:border-[#12C9F3]/30 dark:bg-[#12C9F3]/10">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#063CA4] dark:text-[#12C9F3]" />
            <div className="space-y-1.5 text-xs leading-relaxed text-[var(--tsp-text)]">
              <div className="text-sm font-bold">Habka Lacag-Bixinta</div>
              <p>
                <strong>1.</strong> Geli magacaaga iyo lambarka aad ka dirayso, dooro SIM-ka,
                kadib taabo <strong>Send Money</strong> si aad u dirto{' '}
                <strong>{formatPlainNumber(activeFee)} SLSH</strong>.
              </p>
              <p className="text-[var(--tsp-text-muted)]">
                <strong>2.</strong> Marka lacagtu baxdo, ka qaad <strong>sawir (Screenshot)</strong>{' '}
                fariinta xaqiijinta maanta oo hoos ku soo geli si isla markiiba laguugu furo app-ka.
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
              disabled={saving || screenshotScanning}
            />
          </div>

          <div>
            <label htmlFor="pay-sender-phone" className="mb-1.5 block text-sm font-bold">
              Lambarka aad ka dirayso (Sender Phone)
            </label>
            <input
              id="pay-sender-phone"
              type="tel"
              inputMode="tel"
              value={payerPhone}
              onChange={(e) => setPayerPhone(e.target.value)}
              placeholder="Tusaale: 063 4000000"
              className="tsp-input font-mono"
              disabled={saving || screenshotScanning}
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

          {!pendingRetryProof && (
            <div>
              <div className="mb-1.5 block text-sm font-bold">SIM Card</div>
              <button
                type="button"
                onClick={() => {
                  setSimPickerOpen(true);
                  if (androidNative) {
                    void refreshSims();
                  }
                }}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-4 text-sm font-medium hover:bg-[var(--tsp-surface-subtle)]"
              >
                <span className="flex items-center gap-2 truncate">
                  <Smartphone className="h-4 w-4 shrink-0 text-[#063CA4] dark:text-[#12C9F3]" />
                  <span className="truncate">
                    {androidNative
                      ? simsLoading
                        ? 'SIM-yada waa la akhrinayaa...'
                        : selectedSimLabel || 'Dooro SIM-ka lacagta laga dirayo'
                      : 'SIM Card (TSP Android APK)'}
                  </span>
                </span>
                <span className="whitespace-nowrap text-xs font-semibold text-[#063CA4] dark:text-[#12C9F3]">
                  Dooro
                </span>
              </button>
            </div>
          )}

          {feedbackError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-3 text-sm text-[#E53935]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{feedbackError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={saving || screenshotScanning}
            className="tsp-btn-primary flex w-full items-center justify-center gap-2 px-5 text-sm uppercase"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : pendingRetryProof ? (
              <RefreshCw className="h-4 w-4" />
            ) : (
              <PhoneCall className="h-4 w-4" />
            )}
            <span>
              {saving
                ? 'AKOONKA WAA LA KAYDINAYAA...'
                : pendingRetryProof
                  ? 'DHAMEYSTIR KAYDINTA AKOONKA'
                  : 'SEND MONEY'}
            </span>
          </button>

          {dialedOnce && !pendingRetryProof && (
            <p className="text-center text-xs font-medium text-[#12A150]">
              Marka aad lacagta dirto, fadlan hoos ku soo geli sawirka fariinta xaqiijinta.
            </p>
          )}
        </form>

        {/* Step 2: Mandatory Payment Screenshot Upload */}
        {!pendingRetryProof && (
          <div className="mt-5 space-y-3 rounded-2xl border border-[#063CA4]/35 bg-[#063CA4]/6 p-4 dark:border-[#12C9F3]/40 dark:bg-[#12C9F3]/10">
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#063CA4]/15 text-[#063CA4] dark:bg-[#12C9F3]/20 dark:text-[#12C9F3]">
                <ScanLine className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-extrabold">
                  Tallaabada 2: Soo Geli Sawirka Lacag-Bixinta
                </h2>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--tsp-text-muted)]">
                  Soo geli sawir cad oo muujinaya fariinta lacagta aad maanta dirtay (
                  {formatPlainNumber(activeFee)} SLSH). Hubintu waxay qaadataa ilaa 5 ilbiriqsi.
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
                  className="max-h-52 w-full bg-black/5 object-contain"
                />
              </div>
            )}

            {screenshotScanning && (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-[#063CA4]/30 bg-[var(--tsp-card)] px-3.5 py-3 text-xs font-bold text-[#063CA4] dark:border-[#12C9F3]/30 dark:text-[#12C9F3]">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>
                  Xogtaada waa la hubinayaa... ({Math.max(1, scanElapsedSec)}s)
                </span>
              </div>
            )}

            {screenshotError && (
              <div className="flex items-start gap-2 rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3 py-2.5 text-xs font-medium text-[#E53935]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{screenshotError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={screenshotScanning || saving}
              onClick={handleOpenUploadPicker}
              className="tsp-btn-primary flex w-full items-center justify-center gap-2 px-4 text-xs uppercase disabled:opacity-50"
            >
              {screenshotScanning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ImagePlus className="h-4 w-4" />
              )}
              <span>
                {screenshotScanning
                  ? 'Waa la hubinayaa...'
                  : screenshotPreviewUrl
                    ? 'SOO GELI SAWIR KALE'
                    : 'SOO GELI SAWIRKA LACAG-BIXINTA'}
              </span>
            </button>

            {!isIdentityReady && (
              <p className="text-center text-[11px] font-medium text-[var(--tsp-text-muted)]">
                Fadlan marka hore buuxi magacaaga iyo lambarka aad ka dirayso.
              </p>
            )}
          </div>
        )}

        <div className="mt-4 space-y-2 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-3 text-center">
          <p className="text-[11px] leading-relaxed text-[var(--tsp-text-muted)]">
            Haddii aad caqabad kala kulanto soo gelinta sawirka, la xidhiidh Maamulka adigoo u sheegaya email-kaaga (
            <strong className="text-[var(--tsp-text)]">{displayEmail}</strong>).
          </p>
          {existingUser && !pendingRetryProof && (
            <button
              type="button"
              disabled={checkingApproval || saving}
              onClick={() => void handleManualApprovalCheck()}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3.5 text-xs font-semibold text-[var(--tsp-text)] hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingApproval ? 'animate-spin' : ''}`} />
              <span>Hubi Fasaxa Maamulka</span>
            </button>
          )}
        </div>

        <div className="mt-5 border-t border-[var(--tsp-border)] pt-4 text-center">
          <button
            type="button"
            disabled={saving}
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

      {completedReceipt && (
        <PaymentSuccessModal
          payerName={completedReceipt.payerName}
          senderPhone={completedReceipt.senderPhone}
          recipientNumber={REGISTRATION_PAYMENT_RECIPIENT}
          amountSlsh={completedReceipt.amountSlsh}
          txDateText={completedReceipt.txDateText}
          txRef={completedReceipt.txRef}
          autoEnterSeconds={3}
          onContinue={() => {
            onCompleted(completedReceipt.profile, completedReceipt.signedInUser);
          }}
        />
      )}
    </div>
  );
};
