import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpCircle, CheckCircle2, Download, Loader2, RefreshCw } from 'lucide-react';
import { formatVersionBadge } from '../lib/app-version';
import type { AppUpdateRelease } from '../lib/tsp-types';
import { isAndroidNative } from '../lib/ussd-native';

interface ForceUpdateModalProps {
  open: boolean;
  appliedVersion: string;
  latestRelease: AppUpdateRelease;
  onApplyUpdate: (targetVersion: string) => Promise<void>;
}

type UpdateStage = 'idle' | 'updating' | 'done_reload' | 'done_apk';

function isOfflineBundledAndroidApk(): boolean {
  if (!isAndroidNative() || typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || window.location.protocol === 'capacitor:';
}

export const ForceUpdateModal: React.FC<ForceUpdateModalProps> = ({
  open,
  appliedVersion,
  latestRelease,
  onApplyUpdate,
}) => {
  const [stage, setStage] = useState<UpdateStage>('idle');
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [serverVersionFound, setServerVersionFound] = useState<string | null>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (open) {
      setStage('idle');
      setProgress(0);
      setStatusText('');
      setErrorMsg(null);
      setServerVersionFound(null);
    }
  }, [open, latestRelease.version]);

  // Prevent background scrolling while mandatory update gate is active
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) return null;

  const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

  const handleStartUpdate = async () => {
    if (stage === 'updating') return;
    setErrorMsg(null);
    setStage('updating');
    setProgress(5);
    setStatusText('Waxaa la eegayaa nooca ugu dambeeyey ee system-ka...');

    try {
      // 1) Check live server version endpoint when reachable (best-effort)
      let currentVal = 5;
      const stepTo = async (target: number, delay = 35) => {
        while (currentVal < target && aliveRef.current) {
          currentVal = Math.min(target, currentVal + 5);
          setProgress(currentVal);
          await sleep(delay);
        }
      };

      const checkUrls = [`/version.json?t=${Date.now()}`, `/api/app-version?t=${Date.now()}`];
      for (const checkUrl of checkUrls) {
        try {
          const res = await fetch(checkUrl, {
            cache: 'no-store',
          });
          const contentType = res.headers.get('content-type') || '';
          if (res.ok && contentType.includes('application/json')) {
            const data = (await res.json()) as { version?: unknown };
            if (typeof data.version === 'string' && data.version.trim()) {
              setServerVersionFound(data.version.trim());
              break;
            }
          }
        } catch {
          // Try next endpoint or continue with Firestore update
        }
      }

      await stepTo(25, 35);
      if (!aliveRef.current) return;
      setStatusText('Waxaa la cusboonaysiinayaa kaydka (cache) app-ka...');

      // 2) Refresh service worker & clear stale caches (keeps localStorage/auth intact)
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((reg) => reg.update()));
          if (!isOfflineBundledAndroidApk()) {
            await Promise.all(regs.map((reg) => reg.unregister()));
          }
        } catch {
          // Best-effort SW refresh
        }
      }
      if (typeof window !== 'undefined' && 'caches' in window) {
        try {
          const keys = await window.caches.keys();
          await Promise.all(keys.map((key) => window.caches.delete(key)));
        } catch {
          // Best-effort cache cleanup
        }
      }

      // Smoothly progress through 50% milestone
      await stepTo(50, 45);
      if (!aliveRef.current) return;
      setStatusText('50% — Waxaa la diyaarinayaa isbeddellada cusub ee app-ka...');
      await sleep(220);

      // 3) Apply version & sync Firestore telemetry (without deleting account or local data)
      const offlineApk = isOfflineBundledAndroidApk();
      if (offlineApk && latestRelease.download_url) {
        await stepTo(100, 30);
        if (!aliveRef.current) return;
        setStatusText('100% — APK cusub ayaa diyaar ah (lama tirtirayo app-kaaga).');
        setStage('done_apk');
        return;
      }

      await stepTo(75, 35);
      if (!aliveRef.current) return;
      setStatusText('Waxaa la kaydinayaa update-ka cusub...');
      await onApplyUpdate(latestRelease.version);

      await stepTo(100, 30);
      if (!aliveRef.current) return;

      setStatusText('100% — Update-ku waa diyaar! App-ka ayaa dib u furmaya...');
      setStage('done_reload');

      await sleep(550);
      if (typeof window !== 'undefined' && !offlineApk) {
        window.location.reload();
      }
    } catch (err) {
      if (!aliveRef.current) return;
      setStage('idle');
      setProgress(0);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Cusboonaysiinta way fashilantay. Hubi internet-ka oo mar kale taabo NOW UPDATE.',
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#06143D]/90 p-4 backdrop-blur-md"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="force-update-title"
      aria-describedby="force-update-desc"
    >
      <div className="tsp-card flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden p-5 sm:p-6 shadow-2xl border-2 border-amber-500/50">
        {/* Top Icon & Title */}
        <div className="flex flex-col items-center text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-500">
            {stage === 'done_reload' || stage === 'done_apk' ? (
              <CheckCircle2 className="h-9 w-9 text-[#12A150]" />
            ) : stage === 'updating' ? (
              <Loader2 className="h-9 w-9 animate-spin text-[#063CA4] dark:text-[#12C9F3]" />
            ) : (
              <ArrowUpCircle className="h-9 w-9" />
            )}
          </div>
          <h2 id="force-update-title" className="mt-4 text-xl font-extrabold tracking-tight">
            Fadlan Update-kan Cusub Qaado
          </h2>
          <p id="force-update-desc" className="mt-1 text-xs text-[var(--tsp-text-muted)]">
            Si aad u sii isticmaasho app-ka iyo waxyaabaha cusub, taabo badhanka{' '}
            <strong>NOW UPDATE</strong>. App-ka lama tirtirayo xogtaaduna way badbaadaysaa.
          </p>
        </div>

        {/* Version Comparison */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 text-center">
          <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3 py-2">
            <div className="text-[11px] text-[var(--tsp-text-muted)]">Noocaaga Hadda</div>
            <div className="mt-0.5 font-mono text-base font-extrabold tabular-nums">
              {formatVersionBadge(appliedVersion)}
            </div>
          </div>
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2">
            <div className="text-[11px] text-amber-700 dark:text-amber-300">Nooca Cusub</div>
            <div className="mt-0.5 font-mono text-base font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
              {formatVersionBadge(latestRelease.version)}
            </div>
          </div>
        </div>

        {/* Update Info / Release Notes */}
        <div className="mt-4 min-h-0 flex-1 overflow-y-auto rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-4 space-y-2">
          <div className="text-sm font-extrabold text-[var(--tsp-text)]">
            {latestRelease.title}
          </div>
          <p className="text-xs leading-relaxed text-[var(--tsp-text)] whitespace-pre-wrap break-words">
            {latestRelease.notes}
          </p>
          {serverVersionFound && (
            <div className="pt-1 text-[11px] font-semibold text-[#12A150]">
              Server Live Version: {formatVersionBadge(serverVersionFound)}
            </div>
          )}
        </div>

        {/* Live Progress Bar (0% -> 50% -> 100%) */}
        {stage !== 'idle' && (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-[var(--tsp-text-muted)] truncate pr-2">{statusText}</span>
              <span className="font-mono text-sm text-[#063CA4] dark:text-[#12C9F3] tabular-nums shrink-0">
                {progress}%
              </span>
            </div>
            <div className="h-3.5 w-full overflow-hidden rounded-full bg-[var(--tsp-surface-subtle)] border border-[var(--tsp-border)]">
              <div
                className={`h-full rounded-full transition-all duration-150 ${
                  progress >= 100
                    ? 'bg-[#12A150]'
                    : 'bg-gradient-to-r from-[#063CA4] via-[#12C9F3] to-[#12A150]'
                }`}
                style={{ width: `${Math.max(4, Math.min(100, progress))}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mt-3 rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-xs font-medium text-[#E53935] break-words">
            {errorMsg}
          </div>
        )}

        {/* Bottom Big Non-Dismissible Action Button */}
        <div className="mt-5 space-y-2.5">
          {stage === 'done_apk' && latestRelease.download_url ? (
            <>
              <a
                href={latestRelease.download_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-[#12A150] px-5 text-base font-extrabold uppercase text-white shadow-lg hover:opacity-95"
              >
                <Download className="h-5 w-5 shrink-0" />
                <span>Soo Deji APK ({formatVersionBadge(latestRelease.version)})</span>
              </a>
              <p className="text-center text-[11px] text-[var(--tsp-text-muted)]">
                Marka uu soo dego, dul-ku-rakib app-kaaga (ha tirtirin app-ka hore — xogtaadu way jiraysaa).
              </p>
            </>
          ) : stage === 'done_reload' ? (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-[#12A150] px-5 text-base font-extrabold uppercase text-white shadow-lg hover:opacity-95"
            >
              <RefreshCw className="h-5 w-5 shrink-0" />
              <span>Fur App-ka Cusub</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={stage === 'updating'}
              onClick={() => void handleStartUpdate()}
              className="tsp-btn-primary flex min-h-[54px] w-full items-center justify-center gap-2 px-5 text-base font-extrabold uppercase shadow-lg disabled:opacity-70"
            >
              {stage === 'updating' ? (
                <Loader2 className="h-5 w-5 animate-spin shrink-0" />
              ) : (
                <ArrowUpCircle className="h-5 w-5 shrink-0" />
              )}
              <span>{stage === 'updating' ? `Waa la cusboonaysiinayaa (${progress}%)...` : 'NOW UPDATE'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
