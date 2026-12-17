import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, X } from 'lucide-react';
import { fetchSmsInbox, isSmsSupportedPlatform, resolveSmsContacts } from '../lib/sms-native';
import { filterSmsMessages } from '../lib/sms-search';
import type { SimAccount, SmsMessage } from '../lib/tsp-types';
import type { ClassifiedNativeError } from '../lib/ussd-native';

interface SmsInboxModalProps {
  open: boolean;
  onClose: () => void;
}

export const SmsInboxModal: React.FC<SmsInboxModalProps> = ({ open, onClose }) => {
  const [messages, setMessages] = useState<SmsMessage[]>([]);
  const [sims, setSims] = useState<SimAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ClassifiedNativeError | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [oldApk, setOldApk] = useState(false);

  const [selectedSubId, setSelectedSubId] = useState<number | 'all'>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [contactNames, setContactNames] = useState<Record<string, string>>({});

  const loadInbox = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchSmsInbox(120);
    setMessages(res.messages);
    setSims(res.sims);
    setPermissionDenied(res.permissionDenied);
    setOldApk(res.oldApk);
    setError(res.error ?? null);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (open) {
      void loadInbox();
    } else {
      setSearchOpen(false);
      setSearchQuery('');
      setContactNames({});
      setSelectedSubId('all');
    }
  }, [open, loadInbox]);

  const handleToggleSearch = async () => {
    if (searchOpen) {
      setSearchOpen(false);
      setSearchQuery('');
      setContactNames({});
      return;
    }
    setSearchOpen(true);
    if (isSmsSupportedPlatform() && messages.length > 0) {
      const res = await resolveSmsContacts(messages.map((m) => m.address));
      if (!res.permissionDenied) {
        setContactNames(res.contacts);
      }
    }
  };

  const handleClose = () => {
    setSearchOpen(false);
    setSearchQuery('');
    setContactNames({});
    onClose();
  };

  const simLabelBySubId = useMemo(() => {
    const map = new Map<number, string>();
    for (const s of sims) {
      if (typeof s.subscriptionId === 'number') {
        map.set(s.subscriptionId, s.label);
      }
    }
    return map;
  }, [sims]);

  const filteredMessages = useMemo(
    () =>
      filterSmsMessages(messages, {
        query: searchQuery,
        selectedSubId,
        contactNames,
      }),
    [messages, searchQuery, selectedSubId, contactNames],
  );

  if (!open) return null;

  return (
    <div className="tsp-modal-backdrop" role="dialog" aria-modal="true" aria-label="SMS Inbox">
      <div className="tsp-modal-card flex max-w-xl flex-col p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">SMS Inbox</h2>
            <p className="text-xs text-[var(--tsp-text-muted)]">
              Fariimaha qalabka ku jira (lama diro server ama adeeg AI).
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleToggleSearch()}
              aria-label="Raadi SMS"
              className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--tsp-border)] ${
                searchOpen
                  ? 'bg-[#063CA4] text-white'
                  : 'hover:bg-[var(--tsp-surface-subtle)]'
              }`}
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void loadInbox()}
              disabled={loading}
              aria-label="Cusboonaysii SMS"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--tsp-border)] hover:bg-[var(--tsp-surface-subtle)] disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Xidh SMS Inbox"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--tsp-border)] hover:bg-[var(--tsp-surface-subtle)]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {searchOpen && (
          <div className="mb-3 flex items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Raadi qoraal, lambar, magac, tixraac, taariikh ama waqti..."
              className="tsp-input flex-1"
              autoFocus
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="min-h-[48px] rounded-xl border border-[var(--tsp-border)] px-3 text-xs font-semibold whitespace-nowrap"
              >
                Clear search
              </button>
            )}
          </div>
        )}

        {sims.some((s) => typeof s.subscriptionId === 'number') && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedSubId('all')}
              className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold whitespace-nowrap ${
                selectedSubId === 'all'
                  ? 'bg-[#063CA4] text-white'
                  : 'border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)]'
              }`}
            >
              Dhammaan fariimaha
            </button>
            {sims.map((sim) =>
              typeof sim.subscriptionId === 'number' ? (
                <button
                  key={sim.accountId}
                  type="button"
                  onClick={() => setSelectedSubId(sim.subscriptionId!)}
                  className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold whitespace-nowrap ${
                    selectedSubId === sim.subscriptionId
                      ? 'bg-[#063CA4] text-white'
                      : 'border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)]'
                  }`}
                >
                  {sim.label}
                </button>
              ) : null,
            )}
          </div>
        )}

        <div className="max-h-[55dvh] space-y-2.5 overflow-y-auto pr-1">
          {loading && (
            <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-4 text-center text-sm text-[var(--tsp-text-muted)]">
              Fariimaha ayaa la akhrinayaa...
            </div>
          )}

          {!loading && oldApk && (
            <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 p-4 text-sm text-[#E53935]">
              APK-gan ma laha SmsReader plugin-ka cusub. Fadlan rakib APK cusub oo GitHub Actions soo saaray.
            </div>
          )}

          {!loading && permissionDenied && !oldApk && (
            <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 p-4 text-sm text-[#E53935]">
              Oggolaanshaha SMS-ka waa la diiday. Fadlan ka oggolow Settings → Apps → TSP → Permissions → SMS → Allow, kadib taabo Refresh.
            </div>
          )}

          {!loading && error && !permissionDenied && !oldApk && (
            <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-4 text-sm text-[var(--tsp-text)]">
              {error.message}
            </div>
          )}

          {!loading && !error && filteredMessages.length === 0 && (
            <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-4 text-center text-sm text-[var(--tsp-text-muted)]">
              SMS lama helin.
            </div>
          )}

          {!loading &&
            filteredMessages.map((msg) => {
              const resolvedName =
                msg.contactName ||
                contactNames[msg.address] ||
                contactNames[msg.address.replace(/\s+/g, '')];
              const simLabel =
                msg.subId !== null ? simLabelBySubId.get(msg.subId) : undefined;
              const dateLabel = msg.date
                ? new Date(msg.date).toLocaleString([], {
                    year: 'numeric',
                    month: 'short',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '';

              return (
                <article
                  key={msg.id}
                  className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-bg)] p-3.5"
                >
                  <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
                    <div className="font-bold text-sm">
                      {resolvedName ? `${resolvedName} (${msg.address})` : msg.address}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-[var(--tsp-text-muted)] tabular-nums">
                      {simLabel && <span>{simLabel}</span>}
                      {simLabel && dateLabel && <span aria-hidden="true">·</span>}
                      {dateLabel && <span>{dateLabel}</span>}
                    </div>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-sm text-[var(--tsp-text)]">
                    {msg.body}
                  </p>
                </article>
              );
            })}
        </div>
      </div>
    </div>
  );
};
