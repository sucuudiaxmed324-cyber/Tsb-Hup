import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  subscribeTspNotifications,
  type TspNotificationPayload,
} from '../lib/tsp-notification-events';

export const ToastHost: React.FC = () => {
  const [toasts, setToasts] = useState<TspNotificationPayload[]>([]);

  useEffect(() => {
    const unsub = subscribeTspNotifications((payload) => {
      setToasts((prev) => [payload, ...prev].slice(0, 3));
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== payload.id));
      }, 5500);
    });
    return unsub;
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-4 bottom-4 left-4 z-70 mx-auto flex max-w-md flex-col gap-2"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const toneBorder =
          toast.tone === 'success'
            ? 'border-[#12A150]'
            : toast.tone === 'error'
              ? 'border-[#E53935]'
              : 'border-[#063CA4] dark:border-[#12C9F3]';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start justify-between gap-3 rounded-xl border bg-[var(--tsp-card)] px-4 py-3 shadow-lg ${toneBorder}`}
          >
            <div className="min-w-0">
              <div className="text-sm font-bold">{toast.title}</div>
              <div className="mt-0.5 break-words text-xs text-[var(--tsp-text-muted)]">
                {toast.body}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              aria-label="Xidh ogeysiiska"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--tsp-text-muted)] hover:bg-[var(--tsp-surface-subtle)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
