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
  '\\b(guul|guulaystay|guuleystay|u\\s+dirtay|waad\\s+dirtay|waa\\s+la\\s+diray|la\\s+diray|wareejisay|wareejisey|baxday|successful|success|completed|transferred|sent)\\b';

const PAYMENT_CONTEXT_SOURCE =
  '(51134045|4,?000|229|slsh|shilling|hadhaag|haraag|lacag|dirtay|diray|wareejis|edahab|zaad|somtel|telesom|evc|pin|binka|akoon|account|balance|transfer|insufficient|kuguma\\s*filna|ma\\s*filna|fashil|khalad)';

const failRegex = new RegExp(FAIL_PATTERN_SOURCE, 'i');
const okRegex = new RegExp(OK_PATTERN_SOURCE, 'i');
const paymentContextRegex = new RegExp(PAYMENT_CONTEXT_SOURCE, 'i');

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
  status: 'failed' | 'success' | 'unrelated' | 'unknown';
  title: string;
  body: string;
  tone: ToastTone;
}

export function classifyRegistrationPaymentSms(rawBody: string): RegistrationPaymentSmsResult {
  const trimmed = rawBody.trim().slice(0, 500);
  if (!trimmed) {
    return {
      status: 'unrelated',
      title: 'Fariin Madhan',
      body: '',
      tone: 'info',
    };
  }

  const hasPaymentContext = paymentContextRegex.test(trimmed);

  // Always check fail keywords FIRST
  if (failRegex.test(trimmed)) {
    if (!hasPaymentContext) {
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

  if (okRegex.test(trimmed) && hasPaymentContext) {
    return {
      status: 'success',
      title: 'Lacag-bixinta waa la xaqiijiyey',
      body: trimmed,
      tone: 'success',
    };
  }

  // Some telecom confirmations mention recipient + amount without standard English/Somali keywords
  if (trimmed.includes('51134045') && /4,?000/.test(trimmed)) {
    return {
      status: 'success',
      title: 'Lacag-bixinta waa la xaqiijiyey',
      body: trimmed,
      tone: 'success',
    };
  }

  return {
    status: hasPaymentContext ? 'unknown' : 'unrelated',
    title: 'Fariinta Lacag-Bixinta',
    body: trimmed,
    tone: 'info',
  };
}
