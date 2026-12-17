import type { SmsMessage } from './tsp-types';

const MONTH_NAMES = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

function buildSearchableDateTokens(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const monthIdx = date.getMonth();
  const fullMonth = MONTH_NAMES[monthIdx] ?? '';
  const shortMonth = MONTH_NAMES[monthIdx + 12] ?? fullMonth.slice(0, 3);
  const localeDate = date.toLocaleDateString();
  const localeTime = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return [
    `${yyyy}-${mm}-${dd}`,
    `${dd}/${mm}/${yyyy}`,
    `${mm}/${dd}/${yyyy}`,
    `${hh}:${min}`,
    localeDate,
    localeTime,
    fullMonth,
    shortMonth,
  ]
    .join(' ')
    .toLowerCase();
}

export function filterSmsMessages(
  messages: SmsMessage[],
  options: {
    query: string;
    selectedSubId: number | 'all';
    contactNames?: Record<string, string>;
  },
): SmsMessage[] {
  const normalizedQuery = options.query.trim().toLowerCase();
  const tokens = normalizedQuery ? normalizedQuery.split(/\s+/).filter(Boolean) : [];

  return messages.filter((msg) => {
    if (options.selectedSubId !== 'all') {
      if (msg.subId !== options.selectedSubId) {
        return false;
      }
    }

    if (tokens.length === 0) {
      return true;
    }

    const contactName =
      msg.contactName ||
      options.contactNames?.[msg.address] ||
      options.contactNames?.[msg.address.replace(/\s+/g, '')] ||
      '';

    const haystack = [
      msg.body,
      msg.address,
      contactName,
      buildSearchableDateTokens(msg.date),
    ]
      .join(' ')
      .toLowerCase();

    return tokens.every((token) => haystack.includes(token));
  });
}
