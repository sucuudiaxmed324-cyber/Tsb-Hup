import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  auth,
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

const CACHE_PREFIX = 'tsp_fb_cache_v1_';
const QUEUE_PREFIX = 'tsp_fb_queue_v1_';
const CACHE_META_PREFIX = 'tsp_fb_meta_v1_';

export interface TableFetchResult<T> {
  rows: T[];
  source: 'server' | 'cache';
  hasDownloadedBefore: boolean;
  errorMessage?: string;
}

function resolveUserScope(userId?: string): string {
  const uid = (userId ?? auth.currentUser?.uid ?? '').trim();
  return uid.replace(/[^a-zA-Z0-9_-]/g, '_') || 'anon';
}

function getCacheKey(table: TspTableName, userId?: string): string {
  return `${CACHE_PREFIX}${resolveUserScope(userId)}_${table}`;
}

function getQueueKey(userId?: string): string {
  return `${QUEUE_PREFIX}${resolveUserScope(userId)}`;
}

function getCacheMetaKey(userId?: string): string {
  return `${CACHE_META_PREFIX}${resolveUserScope(userId)}`;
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

export function readCache<T>(table: TspTableName, userId?: string): T[] {
  try {
    const raw = localStorage.getItem(getCacheKey(table, userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function writeCache<T>(table: TspTableName, rows: T[], userId?: string): void {
  try {
    localStorage.setItem(getCacheKey(table, userId), JSON.stringify(rows));
    const meta = readCacheMeta(userId);
    meta[table] = Date.now();
    localStorage.setItem(getCacheMetaKey(userId), JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

function readCacheMeta(userId?: string): Record<string, number> {
  try {
    const raw = localStorage.getItem(getCacheMetaKey(userId));
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function hasDownloadedTable(table: TspTableName, userId?: string): boolean {
  const meta = readCacheMeta(userId);
  return typeof meta[table] === 'number';
}

export function readPendingQueue(userId?: string): QueuedOperation[] {
  try {
    const raw = localStorage.getItem(getQueueKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedOperation[]) : [];
  } catch {
    return [];
  }
}

function writePendingQueue(ops: QueuedOperation[], userId?: string): void {
  try {
    localStorage.setItem(getQueueKey(userId), JSON.stringify(ops));
  } catch {
    // Ignore storage errors
  }
}

export function applyPending<T extends { id: string }>(
  table: TspTableName,
  baseRows: T[],
  userId?: string,
): T[] {
  const ops = readPendingQueue(userId).filter((op) => op.table === table);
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

function sortByCreatedAt<T extends { created_at?: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
}

function mapDocToRow(
  table: TspTableName,
  id: string,
  data: Record<string, unknown>,
): Record<string, unknown> {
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

function sanitizePayload(
  table: TspTableName,
  payload: Record<string, unknown>,
  uid: string,
): Record<string, unknown> {
  switch (table) {
    case 'money_changers': {
      const changerId = String(payload.changer_id ?? '').replace(/[^0-9]/g, '').slice(0, 24);
      const name = String(payload.name ?? '').trim().slice(0, 100);
      if (!changerId || !name) {
        throw new Error('Money Changer ID iyo Name waa khasab.');
      }
      return { user_id: uid, changer_id: changerId, name };
    }
    case 'exchange_amounts': {
      const amount = Number(payload.amount);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
        throw new Error('Qaddarka Exchange waa inuu ka weyn yahay 0.');
      }
      return { user_id: uid, amount };
    }
    case 'currencies': {
      const code = String(payload.code ?? '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 12);
      const name = String(payload.name ?? '').trim().slice(0, 80);
      if (code.length < 2 || !name) {
        throw new Error('Currency Code (2–12 xaraf) iyo Name waa khasab.');
      }
      return { user_id: uid, code, name };
    }
    case 'send_money_amounts': {
      const currency = payload.currency === 'SLSH' ? 'SLSH' : 'USD';
      const amount = Number(payload.amount);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
        throw new Error('Qaddarka Send Money waa inuu ka weyn yahay 0.');
      }
      return { user_id: uid, currency, amount };
    }
  }
}

export async function fetchTable<T extends { id: string; created_at?: string }>(
  table: TspTableName,
  userId?: string,
): Promise<TableFetchResult<T>> {
  const uid = (userId ?? auth.currentUser?.uid ?? '').trim();
  if (!uid) {
    return { rows: [], source: 'cache', hasDownloadedBefore: false };
  }
  const cachedBefore = hasDownloadedTable(table, uid);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const cached = applyPending(table, readCache<T>(table, uid), uid);
    return {
      rows: sortByCreatedAt(cached),
      source: 'cache',
      hasDownloadedBefore: cachedBefore,
      errorMessage: cachedBefore
        ? 'Internet-ku waa maqan yahay — waxaa la muujinayaa nuqulka telefoonka ku kaydsan.'
        : 'Internet-ku waa maqan yahay, qalabkuna weli xog kama soo dejin Firebase.',
    };
  }

  try {
    const q = query(collection(db, table), where('user_id', '==', uid), limit(250));
    const snap = await getDocs(q);
    const serverRows = sortByCreatedAt(
      snap.docs.map(
        (d) => mapDocToRow(table, d.id, d.data() as Record<string, unknown>) as unknown as T,
      ),
    );
    writeCache(table, serverRows, uid);
    return {
      rows: sortByCreatedAt(applyPending(table, serverRows, uid)),
      source: 'server',
      hasDownloadedBefore: true,
    };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.LIST, table);
    }
    const cached = applyPending(table, readCache<T>(table, uid), uid);
    return {
      rows: sortByCreatedAt(cached),
      source: 'cache',
      hasDownloadedBefore: cachedBefore,
      errorMessage: isNetworkOrOfflineError(error)
        ? cachedBefore
          ? 'Firebase lama gaari karo — nuqulkii hore ayaa la muujinayaa.'
          : 'Firebase lama gaari karo, welina xog lama soo dejin.'
        : 'Khalad ayaa ka dhacay akhrinta xogta Firebase.',
    };
  }
}

export function subscribeTable<T extends { id: string; created_at?: string }>(
  table: TspTableName,
  userId: string,
  onData: (result: TableFetchResult<T>) => void,
): () => void {
  const q = query(collection(db, table), where('user_id', '==', userId), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const serverRows = sortByCreatedAt(
        snap.docs.map(
          (d) => mapDocToRow(table, d.id, d.data() as Record<string, unknown>) as unknown as T,
        ),
      );
      writeCache(table, serverRows, userId);
      onData({
        rows: sortByCreatedAt(applyPending(table, serverRows, userId)),
        source: 'server',
        hasDownloadedBefore: true,
      });
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(error, OperationType.LIST, table);
        } catch (err) {
          console.error(err);
        }
      }
    },
  );
}

function enqueueOp(op: QueuedOperation, userId: string): void {
  const queue = readPendingQueue(userId);
  queue.push(op);
  writePendingQueue(queue, userId);
}

export interface MutationOutcome {
  status: 'saved' | 'queued';
  rowId: string;
}

async function executeInsertOnServer(
  table: TspTableName,
  rowId: string,
  payload: Record<string, unknown>,
  uid: string,
): Promise<void> {
  const clean = sanitizePayload(table, payload, uid);
  try {
    await setDoc(doc(db, table, rowId), {
      ...clean,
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
  userId?: string,
): Promise<MutationOutcome> {
  const uid = (userId ?? auth.currentUser?.uid ?? '').trim();
  if (!uid) {
    throw new Error('Fadlan soo gal akoonkaaga ka hor intaadan wax kaydin.');
  }

  const clean = sanitizePayload(table, payload, uid);
  const prefixMap: Record<TspTableName, string> = {
    money_changers: 'mc',
    exchange_amounts: 'ea',
    currencies: 'cur',
    send_money_amounts: 'sma',
  };
  const rowId = makeDocId(prefixMap[table]);
  const optimisticRow = {
    id: rowId,
    ...clean,
    created_at: new Date().toISOString(),
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    enqueueOp(
      {
        opId: makeDocId('op'),
        table,
        kind: 'insert',
        rowId,
        row: optimisticRow,
        createdAt: new Date().toISOString(),
      },
      uid,
    );
    return { status: 'queued', rowId };
  }

  try {
    await executeInsertOnServer(table, rowId, clean, uid);
    const current = readCache<Record<string, unknown> & { id: string }>(table, uid);
    writeCache(table, [...current, optimisticRow], uid);
    return { status: 'saved', rowId };
  } catch (error) {
    if (isNetworkOrOfflineError(error)) {
      enqueueOp(
        {
          opId: makeDocId('op'),
          table,
          kind: 'insert',
          rowId,
          row: optimisticRow,
          createdAt: new Date().toISOString(),
        },
        uid,
      );
      return { status: 'queued', rowId };
    }
    throw error;
  }
}

export async function deleteRow(
  table: TspTableName,
  rowId: string,
  userId?: string,
): Promise<MutationOutcome> {
  const uid = (userId ?? auth.currentUser?.uid ?? '').trim();
  if (!uid) {
    throw new Error('Fadlan soo gal akoonkaaga ka hor intaadan wax tirtirin.');
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    enqueueOp(
      {
        opId: makeDocId('op'),
        table,
        kind: 'delete',
        rowId,
        createdAt: new Date().toISOString(),
      },
      uid,
    );
    return { status: 'queued', rowId };
  }

  try {
    await executeDeleteOnServer(table, rowId);
    const current = readCache<{ id: string }>(table, uid);
    writeCache(
      table,
      current.filter((item) => item.id !== rowId),
      uid,
    );
    return { status: 'saved', rowId };
  } catch (error) {
    if (isNetworkOrOfflineError(error)) {
      enqueueOp(
        {
          opId: makeDocId('op'),
          table,
          kind: 'delete',
          rowId,
          createdAt: new Date().toISOString(),
        },
        uid,
      );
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

export async function flushQueue(userId?: string): Promise<FlushResult> {
  const uid = (userId ?? auth.currentUser?.uid ?? '').trim();
  if (!uid) return { syncedCount: 0, remainingCount: 0 };

  const queue = readPendingQueue(uid);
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
          await executeInsertOnServer(op.table, op.rowId, cleanPayload, uid);
        } else if (op.kind === 'delete') {
          await executeDeleteOnServer(op.table, op.rowId);
        }
        syncedCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastError = isPermissionDeniedError(err)
          ? 'Firebase wuu diiday wax-ka-beddelka; xogta safka ku jirta lama lumin.'
          : msg;
        remaining.push({ ...op, lastError });
        for (let j = i + 1; j < queue.length; j += 1) {
          remaining.push(queue[j]);
        }
        break;
      }
    }
    writePendingQueue(remaining, uid);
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
