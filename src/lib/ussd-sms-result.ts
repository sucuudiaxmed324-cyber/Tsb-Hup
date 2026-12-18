import type { ToastTone } from './tsp-notification-events';

export interface ClassifiedSmsReply {
  status: 'failed' | 'success' | 'unknown';
  title: string;
  body: string;
  tone: ToastTone;
}

export const FAIL_PATTERN_SOURCE =
  '\\b(fashil|fashilmay|khalad|khaldan|kuguma\\s*filna|kugu\\s*filna|ma\\s*filna|lama\\s*dirin|laguma\\s*dirin|ma\\s*suurtogalin|waa\\s*la\\s*joojiyay|failed|fail|insufficient|invalid|declined|unsuccessful|error|not\\s+enough|wrong\\s+pin)\\b';

export const OK_PATTERN_SOURCE =
  '\\b(guul|guulaystay|guuleystay|u\\s+dirtay|waad\\s+dirtay|waa\\s+la\\s+diray|la\\s+diray|ku\\s+shubtay|wareejisay|wareejisey|baxday|successful|success|completed|transferred|sent)\\b';

// Strict pattern passed to native watchReply for registration payment confirmation
export const REGISTRATION_OK_PATTERN_SOURCE =
  'ku\\s+shubtay[\\s\\S]*bank\\s*account[\\s\\S]*cabdifa+ta+x\\s+axmed\\s+cisma+n[\\s\\S]*511[0-9x*]{2,8}';

const failRegex = new RegExp(FAIL_PATTERN_SOURCE, 'i');
const okRegex = new RegExp(OK_PATTERN_SOURCE, 'i');

export function classifyExchangeSmsReply(rawBody: string): ClassifiedSmsReply {
  const trimmed = rawBody.trim().slice(0, 500);

  // Always check fail keywords FIRST so "unsuccessful" is never misclassified as "successful"
  if (failRegex.test(trimmed)) {
    return {
      status: 'failed',
      title: 'Sarrifku waa fashilmay',
      body: trimmed,
      tone: 'error',
    };
  }

  if (okRegex.test(trimmed)) {
    return {
      status: 'success',
      title: 'Sarrifku waa guulaystay',
      body: trimmed,
      tone: 'success',
    };
  }

  return {
    status: 'unknown',
    title: 'Fariinta Sarrifka',
    body: trimmed,
    tone: 'info',
  };
}

export interface RegistrationPaymentSmsResult {
  status: 'failed' | 'success' | 'wrong_transfer' | 'unrelated';
  title: string;
  body: string;
  txRef?: string;
  tone: ToastTone;
}

/**
 * Strictly validates ZAAD/telecom deposit confirmation SMS against the dynamic fee:
 * "[-[--ZAAD SHILLING--]-] Tixraac: ..., waxaad SLSH5000 ku shubtay Bank account:
 * CABDIFAATAX AXMED CISMAAN XASAN(511XXX45), hadhaagaagu waa ..."
 * Reference (Tixraac), time, and remaining balance can change;
 * recipient name (Cabdifaatax Axmed Cismaan), 511... phone, and expectedAmount are strictly required.
 */
function smsMatchesExpectedAmount(rawBody: string, expectedAmount: number): boolean {
  const normalizedFee = Math.max(1, Math.round(expectedAmount));
  const noCommas = rawBody.replace(/,/g, '');
  const feeRegex = new RegExp(`(?:slsh\\s*|\\b)${normalizedFee}(?:\\.00)?\\b`, 'i');
  return feeRegex.test(noCommas);
}

export function classifyRegistrationPaymentSms(
  rawBody: string,
  expectedAmount = 4000,
): RegistrationPaymentSmsResult {
  const trimmed = rawBody.trim().slice(0, 600);
  if (!trimmed) {
    return {
      status: 'unrelated',
      title: 'Fariin Madhan',
      body: '',
      tone: 'info',
    };
  }

  const looksLikeFinancialSms =
    /tixraac|zaad|edahab|slsh|shilling|hadhaag|haraag|bank\s*account|ku\s+shubtay|pin|binka|511[0-9x*]{2,8}/i.test(
      trimmed,
    );

  // Always check failure phrases FIRST
  if (failRegex.test(trimmed)) {
    if (!looksLikeFinancialSms) {
      return {
        status: 'unrelated',
        title: 'Fariin Kale',
        body: trimmed,
        tone: 'info',
      };
    }
    return {
      status: 'failed',
      title: 'Lacag-bixintu ma fulin',
      body: trimmed,
      tone: 'error',
    };
  }

  const hasKuShubtay = /ku\s+shubtay/i.test(trimmed);
  const hasBankAccount = /bank\s*account/i.test(trimmed);
  const hasCabdifaataxName = /cabdifa+ta+x\s+axmed\s+cisma+n(?:\s+xas+an)?/i.test(trimmed);
  const has511Phone = /\b511[0-9x*]{2,8}\b/i.test(trimmed);
  const hasExpectedAmount = smsMatchesExpectedAmount(trimmed, expectedAmount);

  if (hasKuShubtay && hasBankAccount && hasCabdifaataxName && has511Phone && hasExpectedAmount) {
    const txMatch = trimmed.match(/tixraac\s*[:\-]?\s*([A-Za-z0-9-]{4,40})/i);
    return {
      status: 'success',
      title: 'Lacag-bixinta waa la xaqiijiyey',
      body: trimmed,
      txRef: txMatch?.[1],
      tone: 'success',
    };
  }

  if (looksLikeFinancialSms) {
    return {
      status: 'wrong_transfer',
      title: 'Fariintu ma waafaqsana shuruudda',
      body: trimmed,
      tone: 'warning',
    };
  }

  return {
    status: 'unrelated',
    title: 'Fariin Kale',
    body: trimmed,
    tone: 'info',
  };
}
