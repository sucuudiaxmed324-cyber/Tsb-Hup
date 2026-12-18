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
  updateDoc,
  where,
  writeBatch,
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
  CatalogSource,
  CurrencyItem,
  ExchangeAmount,
  MoneyChanger,
  QueuedOperation,
  SendMoneyAmount,
  SendMoneyCurrency,
  TspTableName,
} from './tsp-types';

const CACHE_PREFIX = 'tsp_fb_cache_v1_';
const GLOBAL_CACHE_PREFIX = 'tsp_fb_global_v1_';
const QUEUE_PREFIX = 'tsp_fb_queue_v1_';
const CACHE_META_PREFIX = 'tsp_fb_meta_v1_';

const GLOBAL_COLLECTION_MAP: Record<TspTableName, string> = {
  money_changers: 'global_money_changers',
  exchange_amounts: 'global_exchange_amounts',
  currencies: 'global_currencies',
  send_money_amounts: 'global_send_money_amounts',
};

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

function getGlobalCacheKey(table: TspTableName): string {
  return `${GLOBAL_CACHE_PREFIX}${table}`;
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

function readGlobalCache<T>(table: TspTableName): T[] {
  try {
    const raw = localStorage.getItem(getGlobalCacheKey(table));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeGlobalCache<T>(table: TspTableName, rows: T[]): void {
  try {
    localStorage.setItem(getGlobalCacheKey(table), JSON.stringify(rows));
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
  source: CatalogSource = 'personal',
): Record<string, unknown> {
  const createdAt = toIsoTimestamp(data.created_at);
  switch (table) {
    case 'money_changers':
      return {
        id,
        changer_id: String(data.changer_id ?? ''),
        name: String(data.name ?? ''),
        created_at: createdAt,
        source,
      };
    case 'exchange_amounts':
      return {
        id,
        amount: Number(data.amount ?? 0),
        created_at: createdAt,
        source,
      };
    case 'currencies':
      return {
        id,
        code: String(data.code ?? '').toUpperCase(),
        name: String(data.name ?? ''),
        created_at: createdAt,
        source,
      };
    case 'send_money_amounts':
      return {
        id,
        currency: data.currency === 'SLSH' ? 'SLSH' : 'USD',
        amount: Number(data.amount ?? 0),
        created_at: createdAt,
        source,
      };
  }
}

function sanitizePersonalPayload(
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

function sanitizeGlobalPayload(
  table: TspTableName,
  payload: Record<string, unknown>,
  adminUid: string,
): Record<string, unknown> {
  const { user_id: _ignored, ...rest } = sanitizePersonalPayload(table, payload, adminUid);
  return {
    ...rest,
    published_by_admin: true,
    created_by: adminUid,
  };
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
        ? 'Internet-ku waa maqan yahay — waxaa la muujinayaa xogtii hore u kaydsanayd.'
        : 'Internet-ku waa maqan yahay, welina xog lama soo dejin.',
    };
  }

  try {
    const q = query(collection(db, table), where('user_id', '==', uid), limit(250));
    const snap = await getDocs(q);
    const serverRows = sortByCreatedAt(
      snap.docs.map(
        (d) => mapDocToRow(table, d.id, d.data() as Record<string, unknown>, 'personal') as unknown as T,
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
          ? 'Internet-ka lama gaari karo — xogtii hore ayaa la muujinayaa.'
          : 'Internet-ka lama gaari karo, welina xog lama soo dejin.'
        : 'Khalad ayaa ka dhacay akhrinta xogta.',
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
          (d) => mapDocToRow(table, d.id, d.data() as Record<string, unknown>, 'personal') as unknown as T,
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

export async function fetchGlobalTable<T extends { id: string; created_at?: string }>(
  table: TspTableName,
): Promise<T[]> {
  const globalCol = GLOBAL_COLLECTION_MAP[table];
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return sortByCreatedAt(readGlobalCache<T>(table));
  }
  try {
    const q = query(
      collection(db, globalCol),
      where('published_by_admin', '==', true),
      limit(250),
    );
    const snap = await getDocs(q);
    const rows = sortByCreatedAt(
      snap.docs.map(
        (d) => mapDocToRow(table, d.id, d.data() as Record<string, unknown>, 'global') as unknown as T,
      ),
    );
    writeGlobalCache(table, rows);
    return rows;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.LIST, globalCol);
    }
    return sortByCreatedAt(readGlobalCache<T>(table));
  }
}

export function subscribeGlobalTable<T extends { id: string; created_at?: string }>(
  table: TspTableName,
  onData: (rows: T[]) => void,
): () => void {
  const globalCol = GLOBAL_COLLECTION_MAP[table];
  const q = query(
    collection(db, globalCol),
    where('published_by_admin', '==', true),
    limit(250),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = sortByCreatedAt(
        snap.docs.map(
          (d) => mapDocToRow(table, d.id, d.data() as Record<string, unknown>, 'global') as unknown as T,
        ),
      );
      writeGlobalCache(table, rows);
      onData(rows);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(error, OperationType.LIST, globalCol);
        } catch (err) {
          console.error(err);
        }
      }
    },
  );
}

export async function insertGlobalRow(
  table: TspTableName,
  payload: Record<string, unknown>,
  adminUid?: string,
): Promise<string> {
  const uid = (adminUid ?? auth.currentUser?.uid ?? '').trim();
  if (!uid) {
    throw new Error('Fadlan ku gal akoonka Admin-ka.');
  }
  const globalCol = GLOBAL_COLLECTION_MAP[table];
  const clean = sanitizeGlobalPayload(table, payload, uid);
  const rowId = makeDocId(`g_${table.slice(0, 3)}`);
  try {
    await setDoc(doc(db, globalCol, rowId), {
      ...clean,
      created_at: serverTimestamp(),
    });
    return rowId;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.CREATE, `${globalCol}/${rowId}`);
    }
    throw error;
  }
}

export async function updateGlobalRow(
  table: TspTableName,
  rowId: string,
  payload: Record<string, unknown>,
  adminUid?: string,
): Promise<void> {
  const uid = (adminUid ?? auth.currentUser?.uid ?? '').trim();
  if (!uid) {
    throw new Error('Fadlan ku gal akoonka Admin-ka.');
  }
  const globalCol = GLOBAL_COLLECTION_MAP[table];
  const { user_id: _ignored, ...editableFields } = sanitizePersonalPayload(table, payload, uid);
  try {
    await updateDoc(doc(db, globalCol, rowId), editableFields);
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, `${globalCol}/${rowId}`);
    }
    throw error;
  }
}

export async function batchInsertGlobalChangers(
  items: Array<{ changer_id: string; name: string }>,
  adminUid?: string,
): Promise<{ inserted: number }> {
  const uid = (adminUid ?? auth.currentUser?.uid ?? '').trim();
  if (!uid) {
    throw new Error('Fadlan ku gal akoonka Admin-ka.');
  }

  const sanitized: Array<{ changer_id: string; name: string }> = [];
  for (const item of items) {
    const cleanId = String(item.changer_id ?? '').replace(/[^0-9]/g, '').slice(0, 24);
    const cleanName = String(item.name ?? '').trim().slice(0, 100);
    if (cleanId && cleanName) {
      sanitized.push({ changer_id: cleanId, name: cleanName });
    }
  }
  if (sanitized.length === 0) {
    throw new Error('Ma jiro sarrifle sax ah oo la kaydin karo.');
  }

  const CHUNK_SIZE = 400;
  let inserted = 0;

  try {
    for (let i = 0; i < sanitized.length; i += CHUNK_SIZE) {
      const chunk = sanitized.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const rowId = makeDocId('g_xls');
        batch.set(doc(db, 'global_money_changers', rowId), {
          changer_id: item.changer_id,
          name: item.name,
          published_by_admin: true,
          created_by: uid,
          created_at: serverTimestamp(),
        });
      }
      await batch.commit();
      inserted += chunk.length;
    }
    return { inserted };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.CREATE, 'global_money_changers');
    }
    throw error;
  }
}

export async function deleteGlobalRow(table: TspTableName, rowId: string): Promise<void> {
  const globalCol = GLOBAL_COLLECTION_MAP[table];
  try {
    await deleteDoc(doc(db, globalCol, rowId));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.DELETE, `${globalCol}/${rowId}`);
    }
    throw error;
  }
}

export function mergeCatalogRows<T extends { id: string }>(
  globalRows: T[],
  personalRows: T[],
): T[] {
  const seen = new Set<string>();
  const combined: T[] = [];
  for (const g of globalRows) {
    if (!seen.has(g.id)) {
      seen.add(g.id);
      combined.push(g);
    }
  }
  for (const p of personalRows) {
    if (!seen.has(p.id)) {
      seen.add(p.id);
      combined.push(p);
    }
  }
  return combined;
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
  const clean = sanitizePersonalPayload(table, payload, uid);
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

  const clean = sanitizePersonalPayload(table, payload, uid);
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
    source: 'personal' as CatalogSource,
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
          const {
            id: _ignoredId,
            created_at: _ignoredDate,
            source: _ignoredSource,
            ...cleanPayload
          } = op.row;
          await executeInsertOnServer(op.table, op.rowId, cleanPayload, uid);
        } else if (op.kind === 'delete') {
          await executeDeleteOnServer(op.table, op.rowId);
        }
        syncedCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastError = isPermissionDeniedError(err)
          ? 'Kaydinta xogta waa la diiday; xogtii ku jirtay lama lumin.'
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
