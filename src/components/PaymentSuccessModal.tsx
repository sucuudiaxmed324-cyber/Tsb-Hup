import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { REGISTRATION_PAYMENT_RECIPIENT } from '../lib/firebase';

export interface PaymentSuccessModalProps {
  payerName: string;
  senderPhone?: string;
  recipientNumber?: string;
  amountSlsh: number;
  txDateText?: string;
  txRef?: string;
  autoEnterSeconds?: number;
  onContinue: () => void;
}

interface ConfettiPiece {
  id: number;
  leftPct: number;
  delaySec: number;
  durationSec: number;
  color: string;
  widthPx: number;
  heightPx: number;
  radius: string;
  driftPx: number;
  rotDeg: number;
  kind: 'ribbon' | 'dot' | 'star';
}

const CONFETTI_COLORS = [
  '#F59E0B',
  '#EF4444',
  '#EC4899',
  '#3B82F6',
  '#10B981',
  '#8B5CF6',
  '#14B8A6',
  '#FACC15',
];

function buildConfettiPieces(): ConfettiPiece[] {
  const pieces: ConfettiPiece[] = [];
  const total = 34;
  for (let i = 0; i < total; i += 1) {
    const leftPct = 6 + ((i * 27) % 88);
    const delaySec = ((i * 0.13) % 1.45);
    const durationSec = 1.9 + ((i * 0.17) % 1.15);
    const color = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    const kind: ConfettiPiece['kind'] =
      i % 7 === 0 ? 'star' : i % 3 === 0 ? 'dot' : 'ribbon';
    const driftPx = ((i % 2 === 0 ? 1 : -1) * (8 + ((i * 5) % 18)));
    const rotDeg = ((i % 2 === 0 ? 1 : -1) * (160 + ((i * 23) % 210)));
    pieces.push({
      id: i,
      leftPct,
      delaySec,
      durationSec,
      color,
      widthPx: kind === 'dot' ? 6 : kind === 'star' ? 9 : 4.5,
      heightPx: kind === 'dot' ? 6 : kind === 'star' ? 9 : 11,
      radius: kind === 'dot' ? '9999px' : '2px',
      driftPx,
      rotDeg,
      kind,
    });
  }
  return pieces;
}

function formatFallbackDate(): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function PaymentSuccessModal({
  payerName,
  senderPhone,
  recipientNumber = REGISTRATION_PAYMENT_RECIPIENT,
  amountSlsh,
  txDateText,
  txRef,
  autoEnterSeconds = 3,
  onContinue,
}: PaymentSuccessModalProps) {
  const [secondsLeft, setSecondsLeft] = useState(autoEnterSeconds);
  const [copied, setCopied] = useState(false);
  const didContinueRef = useRef(false);
  const onContinueRef = useRef(onContinue);
  onContinueRef.current = onContinue;

  const confetti = useMemo(() => buildConfettiPieces(), []);
  const displayDate = useMemo(
    () => (txDateText && txDateText.trim() ? txDateText.trim() : formatFallbackDate()),
    [txDateText],
  );
  const displayRef = (txRef && txRef.trim()) ? txRef.trim() : 'TSP-VERIFIED';

  const triggerContinue = () => {
    if (didContinueRef.current) return;
    didContinueRef.current = true;
    onContinueRef.current();
  };

  useEffect(() => {
    const countdownTimer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);

    const autoEnterTimer = window.setTimeout(() => {
      triggerContinue();
    }, Math.max(1500, autoEnterSeconds * 1000 + 200));

    return () => {
      window.clearInterval(countdownTimer);
      window.clearTimeout(autoEnterTimer);
    };
  }, [autoEnterSeconds]);

  const handleCopyRef = async () => {
    try {
      await navigator.clipboard.writeText(displayRef);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#06143D]/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-success-title"
    >
      <div className="relative w-full max-w-[392px] overflow-hidden rounded-[28px] bg-white text-[#101828] shadow-[0_24px_60px_rgba(6,20,61,0.38)]">
        {/* Confetti Header Canvas */}
        <div className="pointer-events-none relative h-[112px] w-full overflow-hidden">
          {confetti.map((piece) => (
            <span
              key={piece.id}
              className="tsp-confetti-piece"
              style={
                {
                  left: `${piece.leftPct}%`,
                  animationDelay: `${piece.delaySec}s`,
                  animationDuration: `${piece.durationSec}s`,
                  '--confetti-drift': `${piece.driftPx}px`,
                  '--confetti-rot': `${piece.rotDeg}deg`,
                } as React.CSSProperties
              }
            >
              {piece.kind === 'star' ? (
                <svg
                  width={piece.widthPx}
                  height={piece.heightPx}
                  viewBox="0 0 12 12"
                  fill={piece.color}
                  aria-hidden="true"
                >
                  <path d="M6 0L7.3 4.7L12 6L7.3 7.3L6 12L4.7 7.3L0 6L4.7 4.7L6 0Z" />
                </svg>
              ) : (
                <span
                  className="block"
                  style={{
                    width: `${piece.widthPx}px`,
                    height: `${piece.heightPx}px`,
                    backgroundColor: piece.color,
                    borderRadius: piece.radius,
                  }}
                />
              )}
            </span>
          ))}
        </div>

        {/* Close Button */}
        <button
          type="button"
          onClick={triggerContinue}
          aria-label="Gal App-ka"
          className="absolute right-4 top-4 z-10 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#344054] transition hover:bg-[#F2F4F7]"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Green Scalloped Checkmark Seal */}
        <div className="-mt-[68px] flex flex-col items-center px-6 text-center">
          <div className="tsp-receipt-badge-pop relative flex h-16 w-16 items-center justify-center">
            <svg
              viewBox="0 0 64 64"
              className="h-16 w-16 drop-shadow-[0_8px_18px_rgba(22,163,74,0.28)]"
              aria-hidden="true"
            >
              <path
                fill="#16A34A"
                d="M32 3l6.2 4.6 7.7-.8 2.8 7.2 7.2 2.8-.8 7.7L60 32l-4.9 7.5.8 7.7-7.2 2.8-2.8 7.2-7.7-.8L32 61l-6.2-4.6-7.7.8-2.8-7.2-7.2-2.8.8-7.7L4 32l4.9-7.5-.8-7.7 7.2-2.8 2.8-7.2 7.7.8L32 3z"
              />
            </svg>
            <Check
              className="absolute h-8 w-8 text-white"
              strokeWidth={3.2}
              aria-hidden="true"
            />
          </div>

          <h2
            id="payment-success-title"
            className="mt-4 text-[21px] font-extrabold tracking-tight text-[#101828]"
          >
            Lacag-Bixintu Waa Guul!
          </h2>
          <p className="mt-1.5 text-[13.5px] font-medium text-[#667085]">
            Waxaad u dirtay{' '}
            <span className="font-bold text-[#344054]">
              {amountSlsh.toLocaleString()} SLSH
            </span>{' '}
            lambarka{' '}
            <span className="font-mono font-bold text-[#344054]">
              {recipientNumber}
            </span>
          </p>
        </div>

        {/* Receipt Details */}
        <div className="mt-6 px-6">
          <p className="text-[13.5px] font-bold text-[#101828]">
            Faahfaahinta Lacag-Bixinta
          </p>

          <div className="mt-3 divide-y divide-[#EEF0F4] text-[13px]">
            <div className="flex items-center justify-between gap-4 py-2.5">
              <span className="text-[#667085]">Magaca</span>
              <span className="truncate font-semibold text-[#101828]">
                {payerName || 'TSP User'}
              </span>
            </div>

            {senderPhone ? (
              <div className="flex items-center justify-between gap-4 py-2.5">
                <span className="text-[#667085]">Lambarka Laga Diray</span>
                <span className="font-mono font-semibold text-[#101828]">
                  {senderPhone}
                </span>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-4 py-2.5">
              <span className="text-[#667085]">Lambarka Loo Diray</span>
              <span className="font-mono font-semibold text-[#101828]">
                {recipientNumber}
              </span>
            </div>

            <div className="flex items-center justify-between gap-4 py-2.5">
              <span className="text-[#667085]">Taariikhda</span>
              <span className="text-right font-semibold text-[#101828]">
                {displayDate}
              </span>
            </div>

            <div className="flex items-center justify-between gap-4 py-3">
              <span className="font-semibold text-[#101828]">Qaddarka</span>
              <span className="text-[16px] font-extrabold text-[#165DFC]">
                {amountSlsh.toLocaleString()} SLSH
              </span>
            </div>
          </div>

          {/* Transaction ID Box with Copy */}
          <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-[#F4F5F7] px-4 py-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#667085]">
                Tixraac (Transaction ID)
              </p>
              <p className="mt-0.5 truncate font-mono text-[14px] font-bold text-[#101828]">
                {displayRef}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyRef}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[#E4E7EC] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#344054] shadow-xs transition hover:bg-[#F9FAFB]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                  <span>La koobiyey</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Footer Action */}
        <div className="mt-5 px-6 pb-6">
          <button
            type="button"
            onClick={triggerContinue}
            className="flex h-12 w-full cursor-pointer items-center justify-center rounded-full bg-[#165DFC] px-5 text-[14.5px] font-bold text-white shadow-[0_8px_20px_rgba(22,93,252,0.28)] transition hover:bg-[#124ED8] active:scale-[0.99]"
          >
            Gal App-ka Hadda {secondsLeft > 0 ? `(${secondsLeft}s)` : ''}
          </button>
          <p className="mt-2.5 text-center text-[11.5px] font-medium text-[#667085]">
            Si otomaatig ah ayaad ugu gudbaysaa gudaha app-ka...
          </p>
        </div>
      </div>
    </div>
  );
}
