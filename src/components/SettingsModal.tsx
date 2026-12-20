import React, { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { formatCurrencyAmount, stripToDigits } from '../lib/tsp-offline';
import type { SendMoneyAmount, SendMoneyCurrency } from '../lib/tsp-types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  serviceLabel?: string;
  sendMoneyAmounts: SendMoneyAmount[];
  onAddAmount: (currency: SendMoneyCurrency, amount: number) => Promise<void>;
  onDeleteAmount: (id: string) => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  serviceLabel,
  sendMoneyAmounts,
  onAddAmount,
  onDeleteAmount,
}) => {
  const [usdInput, setUsdInput] = useState('');
  const [slshInput, setSlshInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  if (!open) return null;

  const usdRows = sendMoneyAmounts.filter((r) => r.currency === 'USD');
  const slshRows = sendMoneyAmounts.filter((r) => r.currency === 'SLSH');

  const handleAdd = async (currency: SendMoneyCurrency) => {
    if (pendingKey) return;
    const raw = currency === 'USD' ? usdInput : slshInput;
    const digits = stripToDigits(raw);
    if (!digits) {
      setErrorMsg(`Fadlan geli qaddar tiro ah oo sax ah (${currency}).`);
      return;
    }
    const num = Number(digits);
    if (!Number.isFinite(num) || num <= 0) {
      setErrorMsg(`Qaddarka ${currency} waa inuu ka weyn yahay 0.`);
      return;
    }

    setErrorMsg(null);
    setPendingKey(`add_${currency}`);
    try {
      await onAddAmount(currency, num);
      if (currency === 'USD') setUsdInput('');
      else setSlshInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Kaydinta way fashilantay.');
    } finally {
      setPendingKey(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (pendingKey) return;
    setErrorMsg(null);
    setPendingKey(`del_${id}`);
    try {
      await onDeleteAmount(id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Tirtirista way fashilantay.');
    } finally {
      setPendingKey(null);
    }
  };

  return (
    <div className="tsp-modal-backdrop" role="dialog" aria-modal="true" aria-label="Send Money Settings">
      <div className="tsp-modal-card max-w-lg p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">
              {serviceLabel ? `${serviceLabel} — Send Money Settings` : 'Send Money Settings'}
            </h2>
            <p className="text-xs text-[var(--tsp-text-muted)]">
              Maamul qaddarrada USD iyo SLSH ee ka muuqda Send Money.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Xidh Settings"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--tsp-border)] hover:bg-[var(--tsp-surface-subtle)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
            {errorMsg}
          </div>
        )}

        <div className="space-y-6">
          {/* USD Amounts */}
          <section className="space-y-3">
            <h3 className="text-sm font-bold">USD Amounts</h3>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                inputMode="numeric"
                value={usdInput}
                onChange={(e) => setUsdInput(stripToDigits(e.target.value))}
                placeholder="Geli qaddar USD (tusaale: 10)"
                className="tsp-input flex-1 tabular-nums"
              />
              <button
                type="button"
                disabled={pendingKey !== null}
                onClick={() => void handleAdd('USD')}
                className="tsp-btn-primary px-4 text-sm whitespace-nowrap"
              >
                {pendingKey === 'add_USD' ? 'Waa la kaydinayaa...' : 'ADD USD AMOUNT'}
              </button>
            </div>
            <div className="space-y-2">
              {usdRows.length === 0 ? (
                <p className="text-xs text-[var(--tsp-text-muted)]">
                  Weli qaddar USD ah lama kaydin.
                </p>
              ) : (
                usdRows.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-2.5"
                  >
                    <span className="font-semibold tabular-nums">
                      {formatCurrencyAmount('USD', row.amount)}
                    </span>
                    <button
                      type="button"
                      disabled={pendingKey !== null}
                      onClick={() => void handleDelete(row.id)}
                      aria-label={`Tirtir ${row.amount} USD`}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <hr className="border-[var(--tsp-border)]" />

          {/* SLSH Amounts */}
          <section className="space-y-3">
            <h3 className="text-sm font-bold">SLSH Amounts</h3>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                inputMode="numeric"
                value={slshInput}
                onChange={(e) => setSlshInput(stripToDigits(e.target.value))}
                placeholder="Geli qaddar SLSH (tusaale: 20000)"
                className="tsp-input flex-1 tabular-nums"
              />
              <button
                type="button"
                disabled={pendingKey !== null}
                onClick={() => void handleAdd('SLSH')}
                className="tsp-btn-primary px-4 text-sm whitespace-nowrap"
              >
                {pendingKey === 'add_SLSH' ? 'Waa la kaydinayaa...' : 'ADD SLSH AMOUNT'}
              </button>
            </div>
            <div className="space-y-2">
              {slshRows.length === 0 ? (
                <p className="text-xs text-[var(--tsp-text-muted)]">
                  Weli qaddar SLSH ah lama kaydin.
                </p>
              ) : (
                slshRows.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-2.5"
                  >
                    <span className="font-semibold tabular-nums">
                      {formatCurrencyAmount('SLSH', row.amount)}
                    </span>
                    <button
                      type="button"
                      disabled={pendingKey !== null}
                      onClick={() => void handleDelete(row.id)}
                      aria-label={`Tirtir ${row.amount} SLSH`}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
