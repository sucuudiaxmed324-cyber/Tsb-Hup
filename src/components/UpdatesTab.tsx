import React, { useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import {
  compareSemver,
  formatVersionBadge,
} from '../lib/app-version';
import type { AppUpdateRelease } from '../lib/tsp-types';

interface UpdatesTabProps {
  appliedVersion: string;
  latestRelease: AppUpdateRelease;
  releases: AppUpdateRelease[];
  hasPendingUpdate: boolean;
  onApplyUpdate: (targetVersion: string) => Promise<void>;
  onCheckUpdates: () => Promise<void>;
}

function formatReleaseDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export const UpdatesTab: React.FC<UpdatesTabProps> = ({
  appliedVersion,
  latestRelease,
  releases,
  hasPendingUpdate,
  onApplyUpdate,
  onCheckUpdates,
}) => {
  const [busy, setBusy] = useState<'apply' | 'check' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleApply = async () => {
    if (busy) return;
    setError(null);
    setBusy('apply');
    try {
      await onApplyUpdate(latestRelease.version);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Cusboonaysiinta app-ka way fashilantay. Fadlan mar kale isku day.',
      );
    } finally {
      setBusy(null);
    }
  };

  const handleCheck = async () => {
    if (busy) return;
    setError(null);
    setBusy('check');
    try {
      await onCheckUpdates();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Hubinta updates-ka way fashilantay.',
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="space-y-5">
      {/* Main Current vs Latest Update Card */}
      <div className="tsp-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                hasPendingUpdate
                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                  : 'bg-[#12A150]/15 text-[#12A150]'
              }`}
            >
              {hasPendingUpdate ? (
                <ArrowUpCircle className="h-6 w-6" />
              ) : (
                <CheckCircle2 className="h-6 w-6" />
              )}
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-extrabold tracking-tight">
                Cusboonaysiinta App-ka (Updates)
              </h1>
              <p className="text-xs text-[var(--tsp-text-muted)]">
                {hasPendingUpdate
                  ? 'Update cusub ayaa diyaar ah oo aad ku dari karto app-kaaga.'
                  : 'App-kaagu wuxuu isticmaalayaa nooca ugu dambeeyey.'}
              </p>
            </div>
          </div>
        </div>

        {/* Version Comparison Metrics */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-4 py-3">
            <div className="text-xs text-[var(--tsp-text-muted)]">Nooca Hadda Ku Jira</div>
            <div className="mt-1 font-mono text-xl font-extrabold tabular-nums">
              {formatVersionBadge(appliedVersion)}
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-4 py-3">
            <div className="text-xs text-[var(--tsp-text-muted)]">Nooca Ugu Dambeeyey</div>
            <div
              className={`mt-1 font-mono text-xl font-extrabold tabular-nums ${
                hasPendingUpdate
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-[#12A150]'
              }`}
            >
              {formatVersionBadge(latestRelease.version)}
            </div>
          </div>
        </div>

        {/* Latest Highlight Box */}
        <div
          className={`rounded-2xl border p-4 space-y-2 ${
            hasPendingUpdate
              ? 'border-amber-500/40 bg-amber-500/10'
              : 'border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm">
              <Sparkles className="h-4 w-4 shrink-0 text-[#063CA4] dark:text-[#12C9F3]" />
              <span>{latestRelease.title}</span>
            </div>
            {latestRelease.is_mandatory && hasPendingUpdate && (
              <span className="text-xs font-extrabold text-[#E53935]">
                Update Muhiim ah
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-[var(--tsp-text)] whitespace-pre-wrap break-words">
            {latestRelease.notes}
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
            {error}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col gap-2.5 sm:flex-row">
          {hasPendingUpdate ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleApply()}
              className="tsp-btn-primary flex flex-1 items-center justify-center gap-2 px-5 text-sm uppercase disabled:opacity-60 whitespace-nowrap"
            >
              {busy === 'apply' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowUpCircle className="h-4 w-4" />
              )}
              <span>
                {busy === 'apply'
                  ? 'Waa la cusboonaysiinayaa...'
                  : 'CUSBOONAYSI APP-KA (UPDATE GAREE)'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleCheck()}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-5 text-sm font-bold hover:bg-[var(--tsp-surface-subtle)] disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${busy === 'check' ? 'animate-spin' : ''}`} />
              <span>
                {busy === 'check' ? 'Waa la hubinayaa...' : 'DIB U HUBI UPDATE-YADA'}
              </span>
            </button>
          )}

          {latestRelease.download_url && (
            <a
              href={latestRelease.download_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#12A150] px-5 text-sm font-bold text-white hover:opacity-95 whitespace-nowrap"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>Soo Deji Faylka APK-ga</span>
            </a>
          )}
        </div>
      </div>

      {/* Changelog / History of Releases */}
      <div className="tsp-card p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold">Liiska Updates-ka La Soo Saaray</h2>
          <p className="text-xs text-[var(--tsp-text-muted)]">
            Halkan kala soco wax kasta oo cusub ee lagu soo kordhiyey app-ka.
          </p>
        </div>

        <div className="divide-y divide-[var(--tsp-border)]">
          {releases.map((rel) => {
            const isApplied = compareSemver(appliedVersion, rel.version) >= 0;
            return (
              <div key={rel.id} className="py-3.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-mono text-xs font-extrabold text-[#063CA4] dark:text-[#12C9F3] tabular-nums">
                      {formatVersionBadge(rel.version)}
                    </span>
                    <span className="font-bold text-sm truncate">{rel.title}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs">
                    <span
                      className={`font-bold ${
                        isApplied
                          ? 'text-[#12A150]'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {isApplied ? 'Waa La Mariyey' : 'Cusub'}
                    </span>
                    <span className="text-[var(--tsp-text-muted)] tabular-nums">
                      · {formatReleaseDate(rel.created_at)}
                    </span>
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-[var(--tsp-text-muted)] whitespace-pre-wrap break-words">
                  {rel.notes}
                </p>
                {rel.download_url && (
                  <div className="pt-1">
                    <a
                      href={rel.download_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#063CA4] dark:text-[#12C9F3] hover:underline"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Soo Deji APK ({formatVersionBadge(rel.version)})</span>
                    </a>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
