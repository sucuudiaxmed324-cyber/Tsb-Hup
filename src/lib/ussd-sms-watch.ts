import type { PluginListenerHandle } from '@capacitor/core';
import {
  isSmsSupportedPlatform,
  requestReadSmsWithGuard,
  SmsReaderNative,
} from './sms-native';
import { notifyTspActivity } from './tsp-notifications';
import {
  classifyExchangeSmsReply,
  FAIL_PATTERN_SOURCE,
  OK_PATTERN_SOURCE,
} from './ussd-sms-result';
import { classifyNativeError } from './ussd-native';

let activeFallbackTimer: number | null = null;
let activeListener: PluginListenerHandle | null = null;

export function stopExchangeSmsWatcher(): void {
  if (activeFallbackTimer !== null) {
    window.clearInterval(activeFallbackTimer);
    activeFallbackTimer = null;
  }
  if (activeListener) {
    void activeListener.remove();
    activeListener = null;
  }
}

export async function prepareAndStartExchangeSmsWatch(): Promise<void> {
  if (!isSmsSupportedPlatform()) return;

  stopExchangeSmsWatcher();

  // Request READ_SMS before dialing so permission dialog isn't hidden behind dialer (capped at 15s)
  const granted = await requestReadSmsWithGuard(15000);
  if (!granted) {
    return;
  }

  try {
    activeListener = await SmsReaderNative.addListener('ussdReply', (event) => {
      const classified = classifyExchangeSmsReply(event.body || '');
      void notifyTspActivity(classified.title, classified.body, classified.tone);
      stopExchangeSmsWatcher();
    });

    await SmsReaderNative.watchReply({
      timeoutMs: 180000,
      failPattern: FAIL_PATTERN_SOURCE,
      okPattern: OK_PATTERN_SOURCE,
    });
  } catch (err) {
    const classifiedErr = classifyNativeError(err);
    if (classifiedErr.kind === 'unimplemented') {
      await startJsFallbackPoller();
    }
  }
}

async function startJsFallbackPoller(): Promise<void> {
  let baselineId: string | null = null;
  let baselineDate = Date.now();

  try {
    const initial = await SmsReaderNative.getInbox({ limit: 5 });
    const latest = initial.messages?.[0];
    if (latest) {
      baselineId = String(latest.id);
      baselineDate = Number(latest.date || Date.now());
    }
  } catch {
    return;
  }

  const startedAt = Date.now();
  activeFallbackTimer = window.setInterval(async () => {
    if (Date.now() - startedAt >= 180000) {
      stopExchangeSmsWatcher();
      return;
    }

    try {
      const res = await SmsReaderNative.getInbox({ limit: 5 });
      const newest = res.messages?.[0];
      if (!newest || !newest.body?.trim()) return;

      const isNewer =
        (baselineId && String(newest.id) !== baselineId && Number(newest.date) >= baselineDate) ||
        (!baselineId && Number(newest.date) > baselineDate);

      if (isNewer) {
        const classified = classifyExchangeSmsReply(newest.body);
        void notifyTspActivity(classified.title, classified.body, classified.tone);
        stopExchangeSmsWatcher();
      }
    } catch {
      // Ignore transient poll failure
    }
  }, 4000);
}
