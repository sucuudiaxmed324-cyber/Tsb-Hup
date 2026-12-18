import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { SimAccount, SmsMessage } from './tsp-types';
import { classifyNativeError, type ClassifiedNativeError } from './ussd-native';

export interface SmsReplyEvent {
  id?: string;
  body: string;
  address?: string;
  date?: number;
  status: 'failed' | 'success' | 'unknown';
  title: string;
}

interface SmsReaderPluginInterface {
  getInbox(options?: { limit?: number }): Promise<{
    messages?: Array<{
      id: string;
      address: string;
      body: string;
      date: number;
      subId?: number | null;
    }>;
    sims?: SimAccount[];
    permissionDenied?: boolean;
  }>;
  requestSmsPermission(): Promise<{ granted: boolean }>;
  resolveContacts(options: { numbers: string[] }): Promise<{
    contacts?: Record<string, string>;
    permissionDenied?: boolean;
  }>;
  watchReply(options: {
    timeoutMs: number;
    failPattern: string;
    okPattern: string;
    failTitle?: string;
    okTitle?: string;
    unknownTitle?: string;
  }): Promise<{ started: boolean }>;
  addListener(
    eventName: 'ussdReply',
    listenerFunc: (event: SmsReplyEvent) => void,
  ): Promise<PluginListenerHandle>;
}

export const SmsReaderNative = registerPlugin<SmsReaderPluginInterface>('SmsReader');

export function isSmsSupportedPlatform(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export interface InboxLoadResult {
  messages: SmsMessage[];
  sims: SimAccount[];
  permissionDenied: boolean;
  oldApk: boolean;
  error?: ClassifiedNativeError;
}

export async function fetchSmsInbox(limitCount = 120): Promise<InboxLoadResult> {
  if (!isSmsSupportedPlatform()) {
    return {
      messages: [],
      sims: [],
      permissionDenied: false,
      oldApk: false,
      error: {
        kind: 'web_unsupported',
        message:
          'Akhrinta SMS Inbox-ka waxay ka shaqaysaa Android APK oo keliya. Web/iPhone ma akhriyi karaan fariimaha SMS-ka.',
      },
    };
  }

  try {
    const res = await SmsReaderNative.getInbox({ limit: limitCount });
    if (res.permissionDenied) {
      return {
        messages: [],
        sims: [],
        permissionDenied: true,
        oldApk: false,
        error: {
          kind: 'permission_denied',
          message:
            'Oggolaanshaha SMS-ka waa la diiday. Tag Settings → Apps → TSP → Permissions → SMS → Allow, kadib taabo Refresh.',
        },
      };
    }

    const messages: SmsMessage[] = Array.isArray(res.messages)
      ? res.messages.map((m) => ({
          id: String(m.id ?? ''),
          address: String(m.address ?? ''),
          body: String(m.body ?? ''),
          date: Number(m.date ?? 0),
          subId: typeof m.subId === 'number' ? m.subId : null,
        }))
      : [];

    const sims = Array.isArray(res.sims) ? res.sims : [];
    return {
      messages,
      sims,
      permissionDenied: false,
      oldApk: false,
    };
  } catch (err) {
    const classified = classifyNativeError(err);
    return {
      messages: [],
      sims: [],
      permissionDenied: classified.kind === 'permission_denied',
      oldApk: classified.kind === 'unimplemented',
      error: classified,
    };
  }
}

export async function resolveSmsContacts(numbers: string[]): Promise<{
  contacts: Record<string, string>;
  permissionDenied: boolean;
}> {
  if (!isSmsSupportedPlatform() || numbers.length === 0) {
    return { contacts: {}, permissionDenied: false };
  }

  try {
    const unique = Array.from(new Set(numbers.map((n) => n.trim()).filter(Boolean))).slice(0, 100);
    const res = await SmsReaderNative.resolveContacts({ numbers: unique });
    return {
      contacts: res.contacts || {},
      permissionDenied: Boolean(res.permissionDenied),
    };
  } catch {
    return { contacts: {}, permissionDenied: false };
  }
}

export async function requestReadSmsWithGuard(timeoutMs = 15000): Promise<boolean> {
  if (!isSmsSupportedPlatform()) return false;
  try {
    const permPromise = SmsReaderNative.requestSmsPermission().then((r) => Boolean(r?.granted));
    const timeoutPromise = new Promise<boolean>((resolve) => {
      window.setTimeout(() => resolve(false), timeoutMs);
    });
    return await Promise.race([permPromise, timeoutPromise]);
  } catch {
    return false;
  }
}
