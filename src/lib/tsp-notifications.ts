import { Capacitor, registerPlugin } from '@capacitor/core';
import { emitTspNotification, type ToastTone } from './tsp-notification-events';

interface TspNotificationsPlugin {
  initialize(): Promise<{ granted?: boolean; channelId?: string }>;
  notify(options: { title: string; body: string; id?: number }): Promise<{ shown?: boolean }>;
}

const TspNotificationsNative = registerPlugin<TspNotificationsPlugin>('TspNotifications');

let initialized = false;

export async function initializeTspNotifications(): Promise<void> {
  if (initialized) return;
  initialized = true;
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return;
  }
  try {
    await TspNotificationsNative.initialize();
  } catch {
    // Failure to initialize notifications must never block USSD or saves
  }
}

export async function notifyTspActivity(
  title: string,
  body: string,
  tone: ToastTone = 'info',
): Promise<void> {
  emitTspNotification(title, body, tone);

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      await initializeTspNotifications();
      await TspNotificationsNative.notify({
        title,
        body,
        id: Math.floor(Date.now() % 1000000),
      });
    } catch {
      // Notification failure must never stop USSD dialing or data writes
    }
  }
}
