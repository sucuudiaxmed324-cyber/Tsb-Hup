import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { ArrowLeft, Loader2 } from 'lucide-react';
import {
  subscribeAllSupportThreadsForAdmin,
  subscribeAllUsersForAdmin,
} from '../lib/firebase';
import type { AdminUserRow, SupportThread } from '../lib/tsp-types';
import { ServiceBrandBadge, SERVICE_THEMES } from './ServiceBrandBadge';
import { SupportChatView } from './SupportChatView';

interface AdminCaawimoViewProps {
  user: User;
  onBack: () => void;
}

function formatShortDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminCaawimoView: React.FC<AdminCaawimoViewProps> = ({ user, onBack }) => {
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedUid, setSelectedUid] = useState('');

  useEffect(() => {
    const unsubThreads = subscribeAllSupportThreadsForAdmin(
      (rows) => {
        setThreads(rows);
        setLoading(false);
        setError(null);
        setSelectedUid((prev) => prev || rows[0]?.user_uid || '');
      },
      (err) => {
        setLoading(false);
        setError(err.message);
      },
    );
    const unsubUsers = subscribeAllUsersForAdmin(
      (rows) => setUsers(rows),
      () => undefined,
    );
    return () => {
      unsubThreads();
      unsubUsers();
    };
  }, []);

  const regularUsers = useMemo(() => users.filter((u) => u.role !== 'admin'), [users]);
  const selectedThread = useMemo(
    () => threads.find((t) => t.user_uid === selectedUid) || null,
    [selectedUid, threads],
  );
  const selectedUserFallback = useMemo(
    () => regularUsers.find((u) => u.uid === selectedUid) || null,
    [regularUsers, selectedUid],
  );

  const theme = SERVICE_THEMES.caawimo;

  return (
    <section className={`tsp-card p-5 space-y-4 ${theme.cardBorderClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <ServiceBrandBadge service="caawimo" size="md" />
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold tracking-tight">CAAWIMO — Admin Chat</h1>
            <p className="text-xs text-[var(--tsp-text-muted)]">
              Halkan ka arag fariimaha, sawirrada, video-yada, iyo codadka users-ka, toosna ugaga jawaab.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 text-xs font-bold text-[var(--tsp-text)] hover:bg-[var(--tsp-surface-subtle)] active:scale-95 transition whitespace-nowrap"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Ku noqo TSP HUp</span>
        </button>
      </div>

      {regularUsers.length > 0 && (
        <select
          aria-label="Dooro user aad la hadasho"
          value={selectedUid}
          onChange={(e) => setSelectedUid(e.target.value)}
          className="tsp-select max-w-md py-2.5 text-xs"
        >
          <option value="">-- Dooro User aad la hadasho --</option>
          {regularUsers.map((u) => (
            <option key={u.uid} value={u.uid}>
              {u.name} ({u.email})
            </option>
          ))}
        </select>
      )}

      {error && (
        <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-xs text-[#E53935]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[240px_1fr]">
        <div className="rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-2 space-y-1.5 max-h-[420px] overflow-y-auto">
          <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-[var(--tsp-text-muted)]">
            Wada-hadallada ({threads.length})
          </div>

          {loading ? (
            <div className="flex items-center gap-2 px-2 py-4 text-xs text-[var(--tsp-text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Waa la soo akhrinayaa...</span>
            </div>
          ) : threads.length === 0 ? (
            <p className="px-2 py-4 text-xs text-[var(--tsp-text-muted)]">
              Weli wax cabasho ah lama soo dirin.
            </p>
          ) : (
            threads.map((t) => {
              const active = selectedUid === t.user_uid;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedUid(t.user_uid)}
                  className={`w-full rounded-xl p-2.5 text-left transition ${
                    active
                      ? 'bg-[#063CA4] text-white shadow-xs'
                      : 'bg-[var(--tsp-card)] text-[var(--tsp-text)] hover:opacity-90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-extrabold">{t.user_name}</span>
                    {t.unread_by_admin && (
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          active ? 'bg-amber-300' : 'bg-[#E53935]'
                        }`}
                      />
                    )}
                  </div>
                  <div
                    className={`mt-0.5 truncate text-[11px] ${
                      active ? 'text-white/85' : 'text-[var(--tsp-text-muted)]'
                    }`}
                  >
                    {t.last_message}
                  </div>
                  <div
                    className={`mt-1 text-[10px] tabular-nums ${
                      active ? 'text-white/70' : 'text-[var(--tsp-text-muted)]'
                    }`}
                  >
                    {formatShortDateTime(t.updated_at)}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="min-w-0 space-y-2">
          {selectedUid ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="font-extrabold truncate">
                    {selectedThread?.user_name || selectedUserFallback?.name || 'TSP User'}
                  </div>
                  <div className="text-[var(--tsp-text-muted)] truncate">
                    {selectedThread?.user_email || selectedUserFallback?.email || selectedUid}
                  </div>
                </div>
                <span className="rounded-lg bg-[#063CA4]/10 px-2.5 py-1 text-[11px] font-bold text-[#063CA4] dark:bg-[#12C9F3]/15 dark:text-[#12C9F3]">
                  Qoraal, Cod, Sawir &amp; Video
                </span>
              </div>

              <SupportChatView
                threadUid={selectedUid}
                threadUserName={
                  selectedThread?.user_name || selectedUserFallback?.name || 'TSP User'
                }
                threadUserEmail={
                  selectedThread?.user_email || selectedUserFallback?.email || 'user@tsp.local'
                }
                currentUserUid={user.uid}
                currentUserName={user.displayName || 'TSP Admin'}
                senderRole="admin"
                emptyTitle="Wada-hadal cusub la bilow user-kan"
                emptyBody="Qor jawaabtaada, soo dir sawir ama video, ama ku duub cod."
              />
            </>
          ) : (
            <div className="flex h-[320px] items-center justify-center rounded-2xl border border-dashed border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-6 text-center text-xs text-[var(--tsp-text-muted)]">
              Dooro wada-hadal dhinaca bidix ka muuqda ama kor ka xulo user si aad ugaga jawaabto.
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
