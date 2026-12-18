import { Capacitor, registerPlugin } from '@capacitor/core';
import { emitTspNotification, type ToastTone } from './tsp-notification-events';

interface TspNotificationsPlugin {
  initialize(): Promise<{ granted?: boolean; channelId?: string }>;
  notify(options: { title: string; body: string; id?: number }): Promise<{ shown?: boolean }>;
  requestAudioPermission(): Promise<{ granted?: boolean }>;
}

const TspNotificationsNative = registerPlugin<TspNotificationsPlugin>('TspNotifications');

let initialized = false;
let webAudioCtx: AudioContext | null = null;
let cachedNotifyAudio: HTMLAudioElement | null = null;
let lastSoundPlayedAt = 0;

function playSynthesizedChime(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    if (!webAudioCtx) {
      webAudioCtx = new AudioCtx();
    }
    if (webAudioCtx.state === 'suspended') {
      void webAudioCtx.resume().catch(() => undefined);
    }
    const now = webAudioCtx.currentTime;
    const notes = [987.77, 1318.51, 1975.53];
    notes.forEach((freq, idx) => {
      if (!webAudioCtx) return;
      const start = now + idx * 0.085;
      const osc = webAudioCtx.createOscillator();
      const gain = webAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.11, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.34);
      osc.connect(gain);
      gain.connect(webAudioCtx.destination);
      osc.start(start);
      osc.stop(start + 0.36);
    });
  } catch {
    // Ignore autoplay/WebAudio restrictions
  }
}

export function playWebNotificationSound(): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastSoundPlayedAt < 650) return;
  lastSoundPlayedAt = now;

  try {
    if (!cachedNotifyAudio) {
      cachedNotifyAudio = new Audio('/sounds/tsp_notify.wav');
      cachedNotifyAudio.preload = 'auto';
      cachedNotifyAudio.volume = 0.72;
    }
    cachedNotifyAudio.currentTime = 0;
    void cachedNotifyAudio.play().catch(() => {
      playSynthesizedChime();
    });
  } catch {
    playSynthesizedChime();
  }
}

export async function requestMicrophonePermission(): Promise<boolean> {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      const res = await TspNotificationsNative.requestAudioPermission();
      return Boolean(res?.granted);
    } catch {
      return false;
    }
  }
  return true;
}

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
    return;
  }

  playWebNotificationSound();
}
