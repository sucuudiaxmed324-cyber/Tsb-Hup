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
