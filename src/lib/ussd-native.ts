import { Capacitor, registerPlugin } from '@capacitor/core';
import type { SimAccount } from './tsp-types';

interface UssdPluginInterface {
  listSims(): Promise<{
    sims?: SimAccount[];
    permissionDenied?: boolean;
  }>;
  call(options: {
    code: string;
    accountId?: string;
  }): Promise<{
    launched?: boolean;
    method?: 'ACTION_CALL' | 'ACTION_DIAL';
    permissionDenied?: boolean;
    error?: string;
  }>;
}

const UssdNative = registerPlugin<UssdPluginInterface>('Ussd');

export type NativeErrorKind =
  | 'permission_denied'
  | 'unimplemented'
  | 'explicit_sim_unavailable'
  | 'web_unsupported'
  | 'unknown';

export interface ClassifiedNativeError {
  kind: NativeErrorKind;
  message: string;
}

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function classifyNativeError(err: unknown): ClassifiedNativeError {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (
    lower.includes('unimplemented') ||
    lower.includes('not implemented') ||
    lower.includes('plugin not found')
  ) {
    return {
      kind: 'unimplemented',
      message:
        'APK-gu waa duug ama plugin-ka native-ka ma laha. Fadlan rakib APK cusub oo GitHub Actions soo saaray.',
    };
  }

  if (
    lower.includes('permission') ||
    lower.includes('read_phone_state') ||
    lower.includes('call_phone') ||
    lower.includes('denied')
  ) {
    return {
      kind: 'permission_denied',
      message:
        'Oggolaanshaha Phone-ka waa la diiday. Tag Settings → Apps → TSP → Permissions → Phone → Allow, kadib dib u cusboonaysii.',
    };
  }

  if (
    lower.includes('account') &&
    (lower.includes('unavailable') || lower.includes('not found') || lower.includes('invalid'))
  ) {
    return {
      kind: 'explicit_sim_unavailable',
      message:
        'SIM-ka la doortay lama heli karo ama waa laga saaray qalabka. Fadlan dib u dooro SIM sax ah.',
    };
  }

  return {
    kind: 'unknown',
    message: msg || 'Khalad aan la filayn ayaa ka dhacay adeegga USSD.',
  };
}

export async function listAndroidSims(): Promise<{
  sims: SimAccount[];
  permissionDenied: boolean;
  error?: ClassifiedNativeError;
}> {
  if (!isAndroidNative()) {
    return {
      sims: [],
      permissionDenied: false,
    };
  }

  try {
    const res = await UssdNative.listSims();
    if (res.permissionDenied) {
      return {
        sims: [],
        permissionDenied: true,
        error: {
          kind: 'permission_denied',
          message:
            'Oggolaanshaha Phone-ka ayaa loo baahan yahay si SIM-yada dhabta ah loo akhriyo. Tag Settings → Apps → TSP → Permissions → Phone → Allow.',
        },
      };
    }
    const sims = Array.isArray(res.sims)
      ? res.sims.filter((s) => typeof s?.accountId === 'string' && s.accountId.trim().length > 0)
      : [];
    return {
      sims,
      permissionDenied: false,
    };
  } catch (err) {
    const classified = classifyNativeError(err);
    return {
      sims: [],
      permissionDenied: classified.kind === 'permission_denied',
      error: classified,
    };
  }
}

export interface UssdDialResult {
  ok: boolean;
  mode: 'native_call' | 'native_dial' | 'web_tel';
  error?: ClassifiedNativeError;
}

export async function dialUssdCode(
  code: string,
  accountId?: string,
): Promise<UssdDialResult> {
  const trimmedCode = code.trim();
  if (!trimmedCode) {
    return {
      ok: false,
      mode: isAndroidNative() ? 'native_call' : 'web_tel',
      error: {
        kind: 'unknown',
        message: 'Koodhka USSD waa madhan yahay.',
      },
    };
  }

  if (isAndroidNative()) {
    try {
      const res = await UssdNative.call({
        code: trimmedCode,
        accountId: accountId || undefined,
      });

      if (res.permissionDenied) {
        return {
          ok: false,
          mode: 'native_call',
          error: {
            kind: 'permission_denied',
            message:
              'Oggolaanshaha Phone-ka waa la diiday. Tag Settings → Apps → TSP → Permissions → Phone → Allow.',
          },
        };
      }

      if (res.launched) {
        return {
          ok: true,
          mode: res.method === 'ACTION_DIAL' ? 'native_dial' : 'native_call',
        };
      }

      return {
        ok: false,
        mode: 'native_call',
        error: {
          kind: 'unknown',
          message: res.error || 'Wicitaanka USSD lama bilaabi karin.',
        },
      };
    } catch (err) {
      const classified = classifyNativeError(err);
      // Never silently fall back to web tel: after an explicit SIM failure
      return {
        ok: false,
        mode: 'native_call',
        error: classified,
      };
    }
  }

  // Web / iPhone fallback using tel:
  try {
    const encoded = `tel:${trimmedCode.replace(/#/g, '%23')}`;
    const link = document.createElement('a');
    link.href = encoded;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return {
      ok: true,
      mode: 'web_tel',
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'web_tel',
      error: {
        kind: 'unknown',
        message: err instanceof Error ? err.message : 'Browser-ku ma furi karin adeegga telefoonka.',
      },
    };
  }
}
