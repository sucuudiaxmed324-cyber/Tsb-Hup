import React, { useState } from 'react';
import { PhoneCall, X } from 'lucide-react';
import { dialUssdCode } from '../lib/ussd-native';
import { emitTspNotification } from '../lib/tsp-notification-events';
import type { SendMoneyCurrency } from '../lib/tsp-types';

interface BalanceModalProps {
  open: boolean;
  onClose: () => void;
}

export const BalanceModal: React.FC<BalanceModalProps> = ({ open, onClose }) => {
  const [currency, setCurrency] = useState<SendMoneyCurrency>('USD');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const generatedUssd = currency === 'USD' ? '*882#' : '*228#';

  const handleCallNow = async () => {
    setErrorMsg(null);
    const res = await dialUssdCode(generatedUssd);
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
              Dooro lacagta si aad u diyaariso koodhka hadhaaga ee shirkadda.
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
              onChange={(e) => setCurrency(e.target.value === 'SLSH' ? 'SLSH' : 'USD')}
              className="tsp-select"
            >
              <option value="USD">USD</option>
              <option value="SLSH">SLSH</option>
            </select>
          </div>

          <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-3.5">
            <div className="text-xs text-[var(--tsp-text-muted)]">Generated USSD</div>
            <div className="mt-1 font-mono text-lg font-bold tabular-nums">{generatedUssd}</div>
          </div>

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
