import React from 'react';
import { Check, RefreshCw, Smartphone, X } from 'lucide-react';
import type { SimAccount } from '../lib/tsp-types';
import { isAndroidNative, type ClassifiedNativeError } from '../lib/ussd-native';

interface SimPickerModalProps {
  open: boolean;
  onClose: () => void;
  sims: SimAccount[];
  selectedAccountId: string | null;
  loading: boolean;
  error: ClassifiedNativeError | null;
  onRefresh: () => void;
  onSelect: (sim: SimAccount) => void;
  description?: string;
}

export const SimPickerModal: React.FC<SimPickerModalProps> = ({
  open,
  onClose,
  sims,
  selectedAccountId,
  loading,
  error,
  onRefresh,
  onSelect,
  description = 'Dooro SIM-ka dhabta ah ee loo isticmaalayo.',
}) => {
  if (!open) return null;

  return (
    <div className="tsp-modal-backdrop" role="dialog" aria-modal="true" aria-label="Dooro SIM-ka">
      <div className="tsp-modal-card max-w-md p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Dooro SIM-ka</h2>
            <p className="text-xs text-[var(--tsp-text-muted)]">{description}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Xidh SIM picker"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--tsp-border)] hover:bg-[var(--tsp-surface-subtle)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mb-3 flex justify-end">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] px-3.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Cusboonaysii SIM-yada
          </button>
        </div>

        {loading && (
          <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-4 text-center text-sm text-[var(--tsp-text-muted)]">
            SIM-yada qalabka ayaa la akhrinayaa...
          </div>
        )}

        {!loading && error && (
          <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 p-4 text-sm text-[#E53935]">
            {error.message}
          </div>
        )}

        {!loading && !error && sims.length === 0 && (
          <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-4 text-center text-sm text-[var(--tsp-text-muted)]">
            {isAndroidNative()
              ? 'SIM diyaar u ah wicitaanka lama helin. Hubi in SIM-ku ku jiro qalabka kadib taabo Cusboonaysii SIM-yada.'
              : 'Doorashada SIM card-ka dhabta ah waxay si buuxda u shaqaysaa marka aad app-ka ku furto Android APK-ga taleefankaaga.'}
          </div>
        )}

        {!loading && sims.length > 0 && (
          <div className="space-y-2">
            {sims.map((sim) => {
              const isSelected = sim.accountId === selectedAccountId;
              return (
                <button
                  key={sim.accountId}
                  type="button"
                  onClick={() => onSelect(sim)}
                  className={`flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition ${
                    isSelected
                      ? 'border-[#063CA4] bg-[#063CA4]/10 dark:border-[#12C9F3] dark:bg-[#12C9F3]/15'
                      : 'border-[var(--tsp-border)] bg-[var(--tsp-bg)] hover:bg-[var(--tsp-surface-subtle)]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Smartphone className="h-5 w-5 shrink-0 text-[#063CA4] dark:text-[#12C9F3]" />
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-sm">{sim.label}</div>
                      {sim.carrierName && (
                        <div className="truncate text-xs text-[var(--tsp-text-muted)]">
                          {sim.carrierName}
                        </div>
                      )}
                    </div>
                  </div>
                  {isSelected && (
                    <Check className="h-5 w-5 shrink-0 text-[#12A150]" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
