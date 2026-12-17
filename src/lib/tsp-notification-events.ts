export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface TspNotificationPayload {
  id: string;
  title: string;
  body: string;
  tone: ToastTone;
  timestamp: number;
}

type NotificationListener = (payload: TspNotificationPayload) => void;

const listeners = new Set<NotificationListener>();

export function subscribeTspNotifications(listener: NotificationListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitTspNotification(
  title: string,
  body: string,
  tone: ToastTone = 'info',
): void {
  const payload: TspNotificationPayload = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title,
    body,
    tone,
    timestamp: Date.now(),
  };
  listeners.forEach((listener) => {
    try {
      listener(payload);
    } catch {
      // Ignore individual subscriber errors
    }
  });
}
