import * as XLSX from 'xlsx';
import { stripToDigits } from './tsp-offline';

export interface ParsedExcelChanger {
  changer_id: string;
  name: string;
  alreadyExists: boolean;
}

export interface ExcelChangerParseResult {
  items: ParsedExcelChanger[];
  newItemsCount: number;
  existingCount: number;
  skippedDuplicates: number;
  skippedInvalid: number;
  sheetName: string;
}

const ID_HEADER_HINTS = [
  'changer_id',
  'changer id',
  'id',
  'lambar',
  'lambarka',
  'number',
  'num',
  'code',
  'koodh',
  'phone',
  'tel',
  'mobile',
  'account',
  'sarrifle id',
  'sarifle id',
];

const NAME_HEADER_HINTS = [
  'name',
  'changer_name',
  'changer name',
  'magac',
  'magaca',
  'sarrifle',
  'sarifle',
  'company',
  'partner',
  'business',
  'full name',
  'title',
];

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function looksLikeNumericId(value: unknown): boolean {
  const raw = String(value ?? '').trim();
  if (!raw) return false;
  const digits = stripToDigits(raw);
  // Treat cells where digits make up most of the non-space value as an ID/number
  const compact = raw.replace(/[\s+()-]/g, '');
  return digits.length >= 2 && digits.length <= 24 && digits.length === compact.length;
}

function looksLikeName(value: unknown): boolean {
  const raw = String(value ?? '').trim();
  if (!raw) return false;
  return /[a-zA-Z\u00C0-\u024F]/.test(raw);
}

function detectColumns(rows: unknown[][]): {
  idCol: number;
  nameCol: number;
  startRow: number;
} {
  // Check the first 5 non-empty rows for explicit headers
  for (let r = 0; r < Math.min(rows.length, 5); r += 1) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;

    let idCol = -1;
    let nameCol = -1;
    for (let c = 0; c < row.length; c += 1) {
      const h = normalizeHeader(row[c]);
      if (!h) continue;
      if (idCol === -1 && ID_HEADER_HINTS.some((hint) => h === hint || h.includes(hint))) {
        idCol = c;
      } else if (
        nameCol === -1 &&
        NAME_HEADER_HINTS.some((hint) => h === hint || h.includes(hint))
      ) {
        nameCol = c;
      }
    }
    if (idCol !== -1 && nameCol !== -1) {
      return { idCol, nameCol, startRow: r + 1 };
    }
  }

  // Fallback: inspect data columns statistically across first 20 rows
  const maxCols = rows.slice(0, 20).reduce((max, r) => Math.max(max, r.length), 0);
  const idScores = new Array<number>(maxCols).fill(0);
  const nameScores = new Array<number>(maxCols).fill(0);

  for (let r = 0; r < Math.min(rows.length, 25); r += 1) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < maxCols; c += 1) {
      if (looksLikeNumericId(row[c])) idScores[c] += 1;
      if (looksLikeName(row[c])) nameScores[c] += 1;
    }
  }

  let bestIdCol = 0;
  let bestIdScore = -1;
  for (let c = 0; c < maxCols; c += 1) {
    if (idScores[c] > bestIdScore) {
      bestIdScore = idScores[c];
      bestIdCol = c;
    }
  }

  let bestNameCol = bestIdCol === 0 ? 1 : 0;
  let bestNameScore = -1;
  for (let c = 0; c < maxCols; c += 1) {
    if (c === bestIdCol) continue;
    if (nameScores[c] > bestNameScore) {
      bestNameScore = nameScores[c];
      bestNameCol = c;
    }
  }

  // If row 0 doesn't look like valid numeric+name data, skip it as a generic header
  const firstRow = rows[0] || [];
  const startRow =
    looksLikeNumericId(firstRow[bestIdCol]) && looksLikeName(firstRow[bestNameCol]) ? 0 : 1;

  return { idCol: bestIdCol, nameCol: bestNameCol, startRow };
}

export async function parseChangersExcelFile(
  file: File,
  existingChangerIds: Set<string>,
): Promise<ExcelChangerParseResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('Faylka Excel-ka ah wax bog (sheet) ah kuma jiro.');
  }

  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  const nonEmptyRows = rawRows.filter(
    (r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== ''),
  );

  if (nonEmptyRows.length === 0) {
    throw new Error('Faylka aad soo gelisay waa madhan yahay.');
  }

  const { idCol, nameCol, startRow } = detectColumns(nonEmptyRows);
  if (idCol === nameCol || nameCol < 0) {
    throw new Error(
      'Faylka waa inuu lahaadaa ugu yaraan laba tiir (column): ID-ga Sarriflaha iyo Magaca Sarriflaha.',
    );
  }

  const seenInFile = new Set<string>();
  const items: ParsedExcelChanger[] = [];
  let skippedDuplicates = 0;
  let skippedInvalid = 0;
  let existingCount = 0;

  for (let i = startRow; i < nonEmptyRows.length; i += 1) {
    const row = nonEmptyRows[i];
    if (!Array.isArray(row)) continue;

    const rawId = row[idCol];
    const rawName = row[nameCol];

    const changerId = stripToDigits(String(rawId ?? '')).slice(0, 24);
    const name = String(rawName ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 100);

    if (!changerId && !name) continue;
    if (!changerId || !name) {
      skippedInvalid += 1;
      continue;
    }

    if (seenInFile.has(changerId)) {
      skippedDuplicates += 1;
      continue;
    }
    seenInFile.add(changerId);

    const alreadyExists = existingChangerIds.has(changerId);
    if (alreadyExists) {
      existingCount += 1;
    }

    items.push({
      changer_id: changerId,
      name,
      alreadyExists,
    });
  }

  if (items.length === 0) {
    throw new Error(
      'Wax sarrifle sax ah lagama helin faylka. Hubi in tiirka 1aad yahay ID (tiro) tiirka 2aadna yahay Magaca.',
    );
  }

  return {
    items,
    newItemsCount: items.length - existingCount,
    existingCount,
    skippedDuplicates,
    skippedInvalid,
    sheetName,
  };
}
