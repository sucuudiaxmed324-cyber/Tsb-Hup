import React, { useState } from 'react';
import { Check, PhoneCall, RefreshCw, Smartphone, X } from 'lucide-react';
import {
  dialUssdCode,
  isAndroidNative,
  type ClassifiedNativeError,
} from '../lib/ussd-native';
import { emitTspNotification } from '../lib/tsp-notification-events';
import type { SendMoneyCurrency, SimAccount, TspService } from '../lib/tsp-types';

interface BalanceModalProps {
  open: boolean;
  onClose: () => void;
  service?: TspService;
  isAdmin?: boolean;
  sims?: SimAccount[];
  selectedSimAccountId?: string | null;
  simsLoading?: boolean;
  simsError?: ClassifiedNativeError | null;
  onRefreshSims?: () => Promise<SimAccount[]>;
  onSelectSim?: (sim: SimAccount) => void;
}

export const BalanceModal: React.FC<BalanceModalProps> = ({
  open,
  onClose,
  service = 'telesom',
  isAdmin = false,
  sims = [],
  selectedSimAccountId = null,
  simsLoading = false,
  simsError = null,
  onRefreshSims,
  onSelectSim,
}) => {
  const [currency, setCurrency] = useState<SendMoneyCurrency>('USD');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const androidNative = isAndroidNative();

  if (!open) return null;

  const generatedUssd =
    service === 'somtel'
      ? '*111#'
      : service === 'soltelco'
        ? currency === 'USD'
          ? '*666#'
          : '*777#'
        : currency === 'USD'
          ? '*882#'
          : '*228#';

  const handleCallNow = async () => {
    setErrorMsg(null);
    let targetAccountId = selectedSimAccountId ?? undefined;

    if (androidNative) {
      let currentSims = sims;
      if (onRefreshSims && (simsLoading || currentSims.length === 0)) {
        currentSims = await onRefreshSims();
      }
      if (currentSims.length >= 2 && !targetAccountId) {
        const msg = 'Waxaa la helay laba SIM. Fadlan dooro SIM-ka aad hadhaagiisa eegayso.';
        setErrorMsg(msg);
        emitTspNotification('Hadhaaga Eeg', msg, 'error');
        return;
      }
      if (targetAccountId && currentSims.length > 0 && !currentSims.some((s) => s.accountId === targetAccountId)) {
        const msg = 'SIM-kii la doortay lama heli karo. Fadlan dib u dooro SIM sax ah.';
        setErrorMsg(msg);
        emitTspNotification('Hadhaaga Eeg', msg, 'error');
        return;
      }
      if (!targetAccountId && currentSims.length === 1) {
        targetAccountId = currentSims[0].accountId;
        onSelectSim?.(currentSims[0]);
      }
    }

    const res = await dialUssdCode(generatedUssd, targetAccountId);
    if (!res.ok && res.error) {
      setErrorMsg(res.error.message);
      emitTspNotification('Hadhaaga Eeg', res.error.message, 'error');
    }
  };

  return (
    <div className="tsp-modal-backdrop" role="dialog" aria-modal="true" aria-label="Hadhaaga Eeg">
      <div className="tsp-modal-card max-w-md p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Hadhaaga Eeg</h2>
            <p className="text-xs text-[var(--tsp-text-muted)]">
              Dooro lacagta iyo SIM-ka si aad u eegto hadhaaga.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Xidh Hadhaaga Eeg"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--tsp-border)] hover:bg-[var(--tsp-surface-subtle)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="balance-currency" className="mb-1.5 block text-sm font-semibold">
              Currency
            </label>
            <select
              id="balance-currency"
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value === 'SLSH' ? 'SLSH' : 'USD');
                setErrorMsg(null);
              }}
              className="tsp-select"
            >
              <option value="USD">USD</option>
              <option value="SLSH">SLSH</option>
            </select>
          </div>

          {androidNative && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">SIM Card</span>
                {onRefreshSims && (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      void onRefreshSims();
                    }}
                    disabled={simsLoading}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] px-2.5 py-1 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${simsLoading ? 'animate-spin' : ''}`} />
                    <span>Cusboonaysii</span>
                  </button>
                )}
              </div>

              {simsLoading && (
                <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-3 text-center text-xs text-[var(--tsp-text-muted)]">
                  SIM-yada qalabka ayaa la akhrinayaa...
                </div>
              )}

              {!simsLoading && simsError && (
                <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 p-3 text-xs text-[#E53935]">
                  {simsError.message}
                </div>
              )}

              {!simsLoading && !simsError && sims.length === 0 && (
                <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-3 text-center text-xs text-[var(--tsp-text-muted)]">
                  SIM lama helin. Taabo Cusboonaysii si aad dib ugu hubiso.
                </div>
              )}

              {!simsLoading && sims.length > 0 && (
                <div className="space-y-2">
                  {sims.map((sim) => {
                    const isSelected = sim.accountId === selectedSimAccountId;
                    return (
                      <button
                        key={sim.accountId}
                        type="button"
                        onClick={() => {
                          onSelectSim?.(sim);
                          setErrorMsg(null);
                        }}
                        className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
                          isSelected
                            ? 'border-[#063CA4] bg-[#063CA4]/10 dark:border-[#12C9F3] dark:bg-[#12C9F3]/15'
                            : 'border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] hover:bg-[var(--tsp-surface-subtle)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Smartphone className="h-4 w-4 shrink-0 text-[#063CA4] dark:text-[#12C9F3]" />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold">{sim.label}</div>
                            {sim.carrierName && (
                              <div className="truncate text-xs text-[var(--tsp-text-muted)]">
                                {sim.carrierName}
                              </div>
                            )}
                          </div>
                        </div>
                        {isSelected && <Check className="h-4 w-4 shrink-0 text-[#12A150]" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {isAdmin && (
            <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-3.5">
              <div className="text-xs text-[var(--tsp-text-muted)]">Generated USSD</div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums">{generatedUssd}</div>
            </div>
          )}

          <p className="text-xs text-[var(--tsp-text-muted)]">
            Qaybtani ma soo dejiso xog API ah; jawaabta hadhaaga waxaa bixisa shirkadda isgaarsiinta.
          </p>

          {errorMsg && (
            <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleCallNow()}
            className="tsp-btn-primary flex w-full items-center justify-center gap-2 px-4 text-sm"
          >
            <PhoneCall className="h-4 w-4" />
            CALL NOW
          </button>
        </div>
      </div>
    </div>
  );
};
