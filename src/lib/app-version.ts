import type { AppUpdateRelease } from './tsp-types';

export const APP_BUILTIN_VERSION = '3.0.0';

export const BUILTIN_RELEASE_TITLE = 'TSP HUp v3.0.0 — Cusboonaysiin Otomaatig ah';

export const BUILTIN_RELEASE_NOTES = [
  '• Qaybtii lacag-bixinta diiwaangelinta oo dhan waa laga saaray app-ka — si toos ah ayaad u geli kartaa.',
  '• APK-gan wuxuu si toos ah ugu xidhmayaa link-ga live-ka ah si isbeddel kasta oo cusub adigoon dib u soo dejin kuugu soo galo.',
  '• Dhammaan adeegyada sarifka iyo lacag-dirista (TELESOM, SOMTEL, SOLTELCO) iyo CAAWIMO sidoodii ayey u shaqeynayaan.',
].join('\n');

export const APPLIED_VERSION_STORAGE_KEY = 'tsp_applied_app_version_v1';
export const NOTIFIED_UPDATE_VERSION_PREFIX = 'tsp_notified_update_v1_';

/**
 * Normalizes any app_version string (including legacy 'TSP APK' / 'TSP Web' / empty)
 * into a clean 3-part semver string ('major.minor.patch') for accurate comparison.
 */
export function normalizeSemver(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || /^tsp\s*(apk|web)$/i.test(trimmed)) {
    return '1.0.0';
  }
  const cleaned = trimmed.replace(/^v/i, '');
  const match = cleaned.match(/^([0-9]+)\.([0-9]+)(?:\.([0-9]+))?$/);
  if (!match) {
    return '1.0.0';
  }
  const major = Number(match[1]) || 0;
  const minor = Number(match[2]) || 0;
  const patch = Number(match[3] || 0) || 0;
  return `${major}.${minor}.${patch}`;
}

export function isValidSemverInput(raw: string): boolean {
  return /^[0-9]+\.[0-9]+(\.[0-9]+)?$/.test(raw.trim().replace(/^v/i, ''));
}

export function formatVersionBadge(raw?: string | null): string {
  return `v${normalizeSemver(raw)}`;
}

/**
 * Compares two semver strings: returns > 0 if a > b, 0 if equal, < 0 if a < b.
 */
export function compareSemver(a?: string | null, b?: string | null): number {
  const pa = normalizeSemver(a).split('.').map(Number);
  const pb = normalizeSemver(b).split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function readStoredAppliedVersion(): string | null {
  try {
    const raw = localStorage.getItem(APPLIED_VERSION_STORAGE_KEY);
    return raw ? normalizeSemver(raw) : null;
  } catch {
    return null;
  }
}

export function setAppliedAppVersion(version: string): string {
  const normalized = normalizeSemver(version);
  try {
    localStorage.setItem(APPLIED_VERSION_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage error
  }
  return normalized;
}

export function getEffectiveAppVersion(): string {
  const stored = readStoredAppliedVersion();
  if (!stored) return APP_BUILTIN_VERSION;
  return compareSemver(stored, APP_BUILTIN_VERSION) > 0 ? stored : APP_BUILTIN_VERSION;
}

export function getDefaultBaselineUpdate(): AppUpdateRelease {
  return {
    id: 'builtin_3_0_0',
    version: APP_BUILTIN_VERSION,
    title: BUILTIN_RELEASE_TITLE,
    notes: BUILTIN_RELEASE_NOTES,
    is_mandatory: true,
    created_by: 'system',
    created_at: '2026-12-22T13:50:00.000Z',
  };
}
