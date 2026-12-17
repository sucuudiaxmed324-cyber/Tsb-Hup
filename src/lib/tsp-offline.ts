import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isNetworkOrOfflineError,
  isPermissionDeniedError,
  OperationType,
} from './firebase';
import type {
  CurrencyItem,
  ExchangeAmount,
  MoneyChanger,
  QueuedOperation,
  SendMoneyAmount,
  SendMoneyCurrency,
  TspTableName,
} from './tsp-types';

const CACHE_PREFIX = 'tsp_cache_v1_';
const QUEUE_KEY = 'tsp_pending_queue_v1';
const CACHE_META_KEY = 'tsp_cache_meta_v1';

export interface TableFetchResult<T> {
  rows: T[];
  source: 'server' | 'cache';
  hasDownloadedBefore: boolean;
  errorMessage?: string;
}

function makeDocId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function toIsoTimestamp(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') {
    return value;
  }
  if (value && typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

export function readCache<T>(table: TspTableName): T[] {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${table}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function writeCache<T>(table: TspTableName, rows: T[]): void {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${table}`, JSON.stringify(rows));
    const meta = readCacheMeta();
    meta[table] = Date.now();
    localStorage.setItem(CACHE_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

function readCacheMeta(): Record<string, number> {
  try {
    const raw = localStorage.getItem(CACHE_META_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function hasDownloadedTable(table: TspTableName): boolean {
  const meta = readCacheMeta();
  return typeof meta[table] === 'number';
}

export function readPendingQueue(): QueuedOperation[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedOperation[]) : [];
  } catch {
    return [];
  }
}

function writePendingQueue(ops: QueuedOperation[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(ops));
  } catch {
    // Ignore storage errors
  }
}

export function applyPending<T extends { id: string }>(
  table: TspTableName,
  baseRows: T[],
): T[] {
  const ops = readPendingQueue().filter((op) => op.table === table);
  let next = [...baseRows];
  for (const op of ops) {
    if (op.kind === 'insert' && op.row) {
      const exists = next.some((item) => item.id === op.rowId);
      if (!exists) {
        next.push(op.row as unknown as T);
      }
    } else if (op.kind === 'delete') {
      next = next.filter((item) => item.id !== op.rowId);
    }
  }
  return next;
}

function mapDocToRow(table: TspTableName, id: string, data: Record<string, unknown>): Record<string, unknown> {
  const createdAt = toIsoTimestamp(data.created_at);
  switch (table) {
    case 'money_changers':
      return {
        id,
        changer_id: String(data.changer_id ?? ''),
        name: String(data.name ?? ''),
        created_at: createdAt,
      };
    case 'exchange_amounts':
      return {
        id,
        amount: Number(data.amount ?? 0),
        created_at: createdAt,
      };
    case 'currencies':
      return {
        id,
        code: String(data.code ?? '').toUpperCase(),
        name: String(data.name ?? ''),
        created_at: createdAt,
      };
    case 'send_money_amounts':
      return {
        id,
        currency: data.currency === 'SLSH' ? 'SLSH' : 'USD',
        amount: Number(data.amount ?? 0),
        created_at: createdAt,
      };
  }
}

export async function fetchTable<T extends { id: string }>(
  table: TspTableName,
): Promise<TableFetchResult<T>> {
  const cachedBefore = hasDownloadedTable(table);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const cached = applyPending(table, readCache<T>(table));
    return {
      rows: cached,
      source: 'cache',
      hasDownloadedBefore: cachedBefore,
      errorMessage: cachedBefore
        ? 'Internet-ku waa maqan yahay — waxaa la muujinayaa nuqulka telefoonka ku kaydsan.'
        : 'Internet-ku waa maqan yahay, qalabkuna weli xog kama soo dejin server-ka.',
    };
  }

  try {
    const q = query(collection(db, table), orderBy('created_at', 'asc'), limit(250));
    const snap = await getDocs(q);
    const serverRows = snap.docs.map(
      (d) => mapDocToRow(table, d.id, d.data() as Record<string, unknown>) as unknown as T,
    );
    writeCache(table, serverRows);
    return {
      rows: applyPending(table, serverRows),
      source: 'server',
      hasDownloadedBefore: true,
    };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.LIST, table);
    }
    const cached = applyPending(table, readCache<T>(table));
    return {
      rows: cached,
      source: 'cache',
      hasDownloadedBefore: cachedBefore,
      errorMessage: isNetworkOrOfflineError(error)
        ? cachedBefore
          ? 'Server-ka lama gaari karo — nuqulkii hore ayaa la muujinayaa.'
          : 'Server-ka lama gaari karo, welina xog lama soo dejin.'
        : 'Khalad ayaa ka dhacay akhrinta xogta server-ka.',
    };
  }
}

function enqueueOp(op: QueuedOperation): void {
  const queue = readPendingQueue();
  queue.push(op);
  writePendingQueue(queue);
}

export interface MutationOutcome {
  status: 'saved' | 'queued';
  rowId: string;
}

async function executeInsertOnServer(
  table: TspTableName,
  rowId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  try {
    await setDoc(doc(db, table, rowId), {
      ...payload,
      created_at: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.CREATE, `${table}/${rowId}`);
    }
    throw error;
  }
}

async function executeDeleteOnServer(table: TspTableName, rowId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, table, rowId));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.DELETE, `${table}/${rowId}`);
    }
    throw error;
  }
}

export async function insertRow(
  table: TspTableName,
  payload: Record<string, unknown>,
): Promise<MutationOutcome> {
  const prefixMap: Record<TspTableName, string> = {
    money_changers: 'mc',
    exchange_amounts: 'ea',
    currencies: 'cur',
    send_money_amounts: 'sma',
  };
  const rowId = makeDocId(prefixMap[table]);
  const optimisticRow = {
    id: rowId,
    ...payload,
    created_at: new Date().toISOString(),
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    enqueueOp({
      opId: makeDocId('op'),
      table,
      kind: 'insert',
      rowId,
      row: optimisticRow,
      createdAt: new Date().toISOString(),
    });
    return { status: 'queued', rowId };
  }

  try {
    await executeInsertOnServer(table, rowId, payload);
    const current = readCache<Record<string, unknown> & { id: string }>(table);
    writeCache(table, [...current, optimisticRow]);
    return { status: 'saved', rowId };
  } catch (error) {
    if (isNetworkOrOfflineError(error)) {
      enqueueOp({
        opId: makeDocId('op'),
        table,
        kind: 'insert',
        rowId,
        row: optimisticRow,
        createdAt: new Date().toISOString(),
      });
      return { status: 'queued', rowId };
    }
    throw error;
  }
}

export async function deleteRow(table: TspTableName, rowId: string): Promise<MutationOutcome> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    enqueueOp({
      opId: makeDocId('op'),
      table,
      kind: 'delete',
      rowId,
      createdAt: new Date().toISOString(),
    });
    return { status: 'queued', rowId };
  }

  try {
    await executeDeleteOnServer(table, rowId);
    const current = readCache<{ id: string }>(table);
    writeCache(
      table,
      current.filter((item) => item.id !== rowId),
    );
    return { status: 'saved', rowId };
  } catch (error) {
    if (isNetworkOrOfflineError(error)) {
      enqueueOp({
        opId: makeDocId('op'),
        table,
        kind: 'delete',
        rowId,
        createdAt: new Date().toISOString(),
      });
      return { status: 'queued', rowId };
    }
    throw error;
  }
}

export interface FlushResult {
  syncedCount: number;
  remainingCount: number;
  lastError?: string;
}

let flushing = false;

export async function flushQueue(): Promise<FlushResult> {
  const queue = readPendingQueue();
  if (queue.length === 0) {
    return { syncedCount: 0, remainingCount: 0 };
  }
  if (flushing || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { syncedCount: 0, remainingCount: queue.length };
  }

  flushing = true;
  const remaining: QueuedOperation[] = [];
  let syncedCount = 0;
  let lastError: string | undefined;

  try {
    for (let i = 0; i < queue.length; i += 1) {
      const op = queue[i];
      try {
        if (op.kind === 'insert' && op.row) {
          const { id: _ignoredId, created_at: _ignoredDate, ...cleanPayload } = op.row;
          await executeInsertOnServer(op.table, op.rowId, cleanPayload);
        } else if (op.kind === 'delete') {
          await executeDeleteOnServer(op.table, op.rowId);
        }
        syncedCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastError = isPermissionDeniedError(err)
          ? 'Server-ku wuu diiday wax-ka-beddelka; xogta safka ku jirta lama lumin.'
          : msg;
        remaining.push({ ...op, lastError });
        // Keep remaining items in order without dropping them
        for (let j = i + 1; j < queue.length; j += 1) {
          remaining.push(queue[j]);
        }
        break;
      }
    }
    writePendingQueue(remaining);
    return {
      syncedCount,
      remainingCount: remaining.length,
      lastError,
    };
  } finally {
    flushing = false;
  }
}

export function formatCurrencyAmount(currency: SendMoneyCurrency, amount: number): string {
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(amount);
  return currency === 'USD' ? `$${formatted}` : `${formatted} SLSH`;
}

export function formatPlainNumber(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(amount);
}

export function stripToDigits(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

export function stripPhoneForUssd(value: string): string {
  return value.replace(/[^0-9+]/g, '');
}

export type { CurrencyItem, ExchangeAmount, MoneyChanger, SendMoneyAmount };
