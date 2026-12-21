import { Capacitor, registerPlugin } from '@capacitor/core';
import { getEffectiveAppVersion } from './app-version';

interface DeviceInfoPlugin {
  getDeviceInfo(): Promise<{
    manufacturer?: string;
    model?: string;
    brand?: string;
    osVersion?: string;
    sdkInt?: number;
    platform?: string;
  }>;
}

const TspDeviceNative = registerPlugin<DeviceInfoPlugin>('TspNotifications');

export interface ClientDeviceTelemetry {
  device_id: string;
  device_model: string;
  device_platform: 'android_apk' | 'web_mobile' | 'web_desktop';
  device_os: string;
  app_version: string;
}

const DEVICE_ID_STORAGE_KEY = 'tsp_device_id_v1';
let cachedTelemetry: ClientDeviceTelemetry | null = null;
let cachedDeviceId: string | null = null;

export function getPersistentDeviceId(): string {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY)?.trim() ?? '';
      if (/^[a-zA-Z0-9_-]{4,40}$/.test(existing)) {
        cachedDeviceId = existing;
        return existing;
      }
      const rand =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
          : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
      const fresh = `dev_${rand}`.slice(0, 36);
      window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, fresh);
      cachedDeviceId = fresh;
      return fresh;
    }
  } catch {
    // Fallback if storage is unavailable
  }
  const fallback = `dev_${Date.now().toString(36)}`.slice(0, 36);
  cachedDeviceId = fallback;
  return fallback;
}

export function clearDeviceTelemetryCache(): void {
  cachedTelemetry = null;
}

function detectBrowserName(ua: string): string {
  if (/Edg\//i.test(ua)) return 'Edge';
  if (/OPR\//i.test(ua) || /Opera/i.test(ua)) return 'Opera';
  if (/SamsungBrowser/i.test(ua)) return 'Samsung Internet';
  if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) return 'Chrome';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) return 'Safari';
  return 'Browser';
}

function detectWebOs(ua: string): string {
  if (/Android\s+([0-9.]+)/i.test(ua)) {
    const m = ua.match(/Android\s+([0-9.]+)/i);
    return m ? `Android ${m[1]}` : 'Android';
  }
  if (/iPhone|iPad|iPod/i.test(ua)) {
    const m = ua.match(/OS\s+([0-9_]+)/i);
    return m ? `iOS ${m[1].replace(/_/g, '.')}` : 'iOS';
  }
  if (/Windows NT/i.test(ua)) return 'Windows';
  if (/Mac OS X/i.test(ua)) return 'macOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Web';
}

function formatAndroidDeviceName(manufacturer?: string, model?: string, brand?: string): string {
  const mfg = (manufacturer || brand || '').trim();
  const mdl = (model || '').trim();
  if (!mfg && !mdl) return 'Android Phone (APK)';
  if (mfg && mdl) {
    const niceMfg = mfg.charAt(0).toUpperCase() + mfg.slice(1);
    if (mdl.toLowerCase().startsWith(mfg.toLowerCase())) {
      return mdl.slice(0, 120);
    }
    return `${niceMfg} ${mdl}`.slice(0, 120);
  }
  return (mdl || mfg).slice(0, 120);
}

export async function getClientDeviceTelemetry(): Promise<ClientDeviceTelemetry> {
  const effectiveVersion = getEffectiveAppVersion();
  const deviceId = getPersistentDeviceId();
  if (cachedTelemetry) {
    cachedTelemetry = {
      ...cachedTelemetry,
      device_id: deviceId,
      app_version: effectiveVersion,
    };
    return cachedTelemetry;
  }

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      const info = await TspDeviceNative.getDeviceInfo();
      cachedTelemetry = {
        device_id: deviceId,
        device_model: formatAndroidDeviceName(info.manufacturer, info.model, info.brand),
        device_platform: 'android_apk',
        device_os: (info.osVersion || 'Android').slice(0, 60),
        app_version: effectiveVersion,
      };
      return cachedTelemetry;
    } catch {
      cachedTelemetry = {
        device_id: deviceId,
        device_model: 'Android Phone (APK)',
        device_platform: 'android_apk',
        device_os: 'Android',
        app_version: effectiveVersion,
      };
      return cachedTelemetry;
    }
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const browser = detectBrowserName(ua);
  const os = detectWebOs(ua);

  let modelLabel = `${browser} (${os})`;
  if (/iPhone/i.test(ua)) modelLabel = `iPhone · ${browser}`;
  else if (/iPad/i.test(ua)) modelLabel = `iPad · ${browser}`;
  else if (/Android/i.test(ua)) {
    const smMatch = ua.match(/Android[^;]*;\s*([^)]+?)(?:\s*Build\/|\))/i);
    const extracted = smMatch?.[1]?.trim();
    modelLabel = extracted && extracted.toLowerCase() !== 'k'
      ? `${extracted} · ${browser}`
      : `Android Web · ${browser}`;
  }

  cachedTelemetry = {
    device_id: deviceId,
    device_model: modelLabel.slice(0, 120),
    device_platform: isMobile ? 'web_mobile' : 'web_desktop',
    device_os: os.slice(0, 60),
    app_version: effectiveVersion,
  };
  return cachedTelemetry;
}
