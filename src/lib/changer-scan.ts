import type { MoneyChanger } from './tsp-types';

const CONFUSION_MAP: Record<string, string> = {
  O: '0',
  o: '0',
  Q: '0',
  D: '0',
  I: '1',
  i: '1',
  l: '1',
  '|': '1',
  S: '5',
  s: '5',
  B: '8',
  Z: '2',
  z: '2',
};

function normalizeOcrToken(token: string): string {
  return token
    .split('')
    .map((ch) => CONFUSION_MAP[ch] ?? ch)
    .join('');
}

export interface ChangerScanExtraction {
  matchedDigits: string | null;
  matchedChanger: MoneyChanger | null;
  rawCandidates: string[];
}

export function extractSixDigitChangerId(rawText: string): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();

  // Match standalone sequences of 6 characters with optional separators (-, space, dot)
  // Avoid extracting 6 digits from inside a longer phone number (7+ digits).
  const lines = rawText.split(/[\r\n,;]+/);
  for (const line of lines) {
    // 1. Check direct/separated groups that aren't part of longer digit runs
    const tokenRegex = /(?:^|[^0-9A-Za-z])([0-9OoQqDIil|SsBZz]{1,6}(?:[\s.\-]?[0-9OoQqDIil|SsBZz]{1,5}){0,5})(?=$|[^0-9A-Za-z])/g;
    let match: RegExpExecArray | null;
    while ((match = tokenRegex.exec(line)) !== null) {
      const rawGroup = match[1];
      const normalized = normalizeOcrToken(rawGroup).replace(/[\s.\-]/g, '');
      if (/^\d{6}$/.test(normalized) && !seen.has(normalized)) {
        seen.add(normalized);
        candidates.push(normalized);
      }
    }
  }

  return candidates;
}

export function matchChangerFromOcrText(
  rawText: string,
  changers: MoneyChanger[],
): ChangerScanExtraction {
  const rawCandidates = extractSixDigitChangerId(rawText);
  if (rawCandidates.length === 0) {
    return {
      matchedDigits: null,
      matchedChanger: null,
      rawCandidates: [],
    };
  }

  for (const candidate of rawCandidates) {
    const found = changers.find((c) => c.changer_id.trim() === candidate);
    if (found) {
      return {
        matchedDigits: candidate,
        matchedChanger: found,
        rawCandidates,
      };
    }
  }

  return {
    matchedDigits: rawCandidates[0],
    matchedChanger: null,
    rawCandidates,
  };
}
