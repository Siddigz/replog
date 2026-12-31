// Sends what changed on this device to the online store, and takes in what changed on others.
import { MAX_DATA, PAGE } from '../../server/src/shared';
import type { Change, CopyInfo, CopyReply, SyncReply, SyncRequest } from '../../server/src/shared';
import type { Db, SqlValue } from './db';
import { goOn, reviveUsed } from './revive';
import { SCHEMA, TABLES } from './schema';
import { FIRST_BY_HAND, LEFT_OPEN, createStore } from './store';
import type { Store } from './store';
import { BadBackupError, checkRows, dataOf, writeRows } from './transfer';
import type { Row } from './transfer';
import { columnsOf } from './values';
import type { Column } from './values';

export type Reason = 'offline' | 'key' | 'old app' | 'old store' | 'server';
export type SyncResult = { ok: true } | { ok: false; reason: Reason };

/** `url` is the start of the online store's address, such as https://example.com. */
export interface SyncDeps {
  fetch: typeof fetch;
  url: string;
  key: string;
  now(): number;
  /** Ends it, as if the network were gone. */
  signal?: AbortSignal;
  /** Called once at the end, when something here changed. */
  onReceived?(): void;
}

/** Why the online store could not be used. */
export class SyncError extends Error {
  constructor(readonly reason: Reason) {
    super(`The online backup could not be reached: ${reason}`);
  }
}

const REPLY_TIME = 60_000;                       // ms to wait for a whole reply
const WARN_AFTER = 7 * 86_400_000;

// What the table `local` holds for a sync. The store also keeps `added` there: what the last workout added to its
// gym. `waiting_since` is when a sync first found unsent rows, until one is complete.
type LocalKey = 'store' | 'since' | 'last_sync' | 'waiting_since';

async function readLocal(db: Db): Promise<Partial<Record<LocalKey, string>>> {
  const rows = await db.all<{ key: LocalKey; value: string }>('SELECT key, value FROM local');
  return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
}

const setLocal = (db: Db, key: LocalKey, value: string | number): Promise<void> =>
  db.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [key, String(value)]);

/** A time that was kept here. One to come is from when the clock was ahead, and says nothing. */
const timeOf = (kept: string | undefined, now: number): number | null =>
  (kept === undefined || Number(kept) > now ? null : Number(kept));

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

type Asked = Pick<SyncDeps, 'fetch' | 'url' | 'signal'>;

async function request({ fetch, url, signal }: Asked, path: string, key: string | null, body?: SyncRequest): Promise<{ status: number; text: string }> {
  if (signal?.aborted) throw new SyncError('offline');

  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener('abort', stop);
  const timer = setTimeout(stop, REPLY_TIME);
  try {
    // A browser refuses to run its fetch as a method of another object.
    const response = await fetch(url + path, {
      method: body ? 'POST' : 'GET',
      headers: { ...key !== null && { authorization: `Bearer ${key}` }, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
      // The store never sends elsewhere. What does may not get the data.
      redirect: 'error',
      signal: controller.signal,
      // React Native's types do not have it, but Expo's fetch does.
    } as RequestInit);
    return { status: response.status, text: await response.text() };
  } catch {
    throw new SyncError('offline');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

async function ask(deps: SyncDeps, path: string, body?: SyncRequest): Promise<{ status: number; reply: unknown }> {
  // Such a key cannot be put in a header, and would look like having no network.
  if (!/^[\x21-\x7e]+$/.test(deps.key)) throw new SyncError('key');
  const { status, text } = await request(deps, path, deps.key, body);
  if (status === 401) throw new SyncError('key');
  try {
    return { status, reply: JSON.parse(text) };
  } catch {
    throw new SyncError('server');               // such as the login page of a Wi-Fi network
  }
}

/**
 * A row from before the tables changed lacks the columns that are new. They get what the change gave the rows here: their
 * default, or nothing. One that has neither is not filled in, and the row is then refused.
 */
async function withNewColumns(db: Db, table: string, rows: Row[], columns: Column[]): Promise<Row[]> {
  if (rows.every((row) => columns.every(({ name }) => Object.hasOwn(row, name)))) return rows;
  const defaults = new Map((await db.all<{ name: string; text: string }>(
    'SELECT name, dflt_value AS text FROM pragma_table_info(?) WHERE dflt_value IS NOT NULL', [table])).map(({ name, text }) => [name, text]));
  const added: Record<string, SqlValue> = {};
  for (const { name, nullable } of columns) {
    const text = defaults.get(name);
    // As it is written in the schema: a number, or text between quotes.
    if (text !== undefined) added[name] = text.startsWith("'") ? text.slice(1, -1).replaceAll("''", "'") : Number(text);
    else if (nullable) added[name] = null;
  }
  return rows.map((row) => ({ ...added, ...row }));
}

type Received = { table: string; columns: Column[]; rows: Row[] }[];

/** The rows of a reply by table, checked as an import is. One bad row refuses them all. */
async function readChanges(db: Db, changes: unknown): Promise<Received> {
  if (!Array.isArray(changes)) throw new SyncError('server');
  const byTable = new Map<string, Row[]>();
  for (const change of changes as unknown[]) {
    if (!isObject(change) || !TABLES.includes(change.table as string)) throw new SyncError('server');
    let row: unknown;
    try {
      row = JSON.parse(change.data as string);
    } catch {
      throw new SyncError('server');
    }
    if (!isObject(row) || row.id !== change.id || row.updated_at !== change.updated_at
      || row.deleted !== change.deleted) throw new SyncError('server');
    const table = change.table as string;
    const rows = byTable.get(table);
    // Still to be checked.
    if (rows) rows.push(row as Row);
    else byTable.set(table, [row as Row]);
  }

  const received: Received = [];
  for (const [table, rows] of byTable) {
    const columns = await columnsOf(db, table);
    try {
      received.push({ table, columns, rows: checkRows(table, await withNewColumns(db, table, rows, columns), columns) });
    } catch (error) {
      if (error instanceof BadBackupError) throw new SyncError('server');
      throw error;
    }
  }
  return received;
}

function canSend(table: string, row: Row, columns: Column[], data: string): boolean {
  if (data.length > MAX_DATA) return false;
  try {
    checkRows(table, [row], columns);
    return true;
  } catch (error) {
    if (error instanceof BadBackupError) return false;
    throw error;
  }
}

/**
 * Up to one request of unsent rows. A row that the online store or another device would refuse is left out,
 * since it would hold back the rest, and stays unsent.
 */
async function unsent(db: Db): Promise<Change[]> {
  const changes: Change[] = [];
  for (const table of TABLES) {
    const columns = await columnsOf(db, table);
    const names = columns.map(({ name }) => `"${name}"`).join(', ');
    let after = '';
    for (;;) {
      const rows = await db.all<Row>(
        `SELECT ${names} FROM "${table}" WHERE dirty = 1 AND id > ? ORDER BY id LIMIT ?`, [after, PAGE]);
      for (const row of rows) {
        const data = dataOf(row, columns);
        if (!canSend(table, row, columns, data)) continue;
        changes.push({ table, id: row.id, updated_at: row.updated_at, deleted: row.deleted as 0 | 1, data });
        if (changes.length === PAGE) return changes;
      }
      if (rows.length < PAGE) break;
      after = rows[rows.length - 1].id;
    }
  }
  return changes;
}

// What a set adds to a gym, or a move takes back, is dated long before it was written: see `linkMachine` in store.ts.
const UNDATED = ['machine_gyms', 'exercise_gyms'];
// So is the end of a workout that was left open, but when that was is kept: see `endLeftOpen` there.
const dateOf = (table: string): string => (UNDATED.includes(table) ? '0' : table !== 'workouts' ? 'updated_at'
  : `MAX(updated_at, COALESCE((SELECT CAST(value AS INTEGER) FROM local WHERE key = '${LEFT_OPEN}' || workouts.id), 0))`);
const unsentRows = TABLES.map((table) =>
  `SELECT ${dateOf(table)} AS updated_at FROM "${table}" WHERE dirty = 1`).join(' UNION ALL ');

/**
 * How many rows are unsent, and when the oldest changed. Rows of no known time count from `undated`. What was made
 * by use or by an import is dated 0, and a little later with each change. A date to come is from when the clock was ahead.
 */
async function waitingRows(db: Db, now: number, undated: number | null): Promise<{ waiting: number; oldest: number | null }> {
  const [found] = await db.all<{ waiting: number; oldest: number | null }>(
    `SELECT COUNT(*) AS waiting, MIN(CASE WHEN updated_at < ${FIRST_BY_HAND} OR updated_at > ? THEN ? ELSE updated_at END) AS oldest
     FROM (${unsentRows})`, [now, undated]);
  return found;
}

const newStore = (db: Db, now: () => number): Store =>
  createStore(db, { now, newId: () => { throw new Error('A synced row has no id'); } });

/**
 * What to send next, or null when all is done. `received` tells that the online store has nothing more. Calls `onRevived`
 * if a set that came in brought something back.
 */
function nextRequest(db: Db, now: () => number, received: boolean, onRevived: () => void): Promise<SyncRequest | null> {
  return db.transaction(async (tx) => {
    // Only now, since the set, its workout and the machine can come in different pages.
    if (received && await reviveUsed(tx)) onRevived();
    const changes = await unsent(tx);
    const { waiting } = await waitingRows(tx, now(), null);
    const local = await readLocal(tx);
    if (waiting > 0 && timeOf(local.waiting_since, now()) === null) await setLocal(tx, 'waiting_since', now());
    if (received && changes.length === 0) {
      // With a row that could not be sent, the backup is not complete.
      if (waiting === 0) {
        await setLocal(tx, 'last_sync', now());
        await tx.run(`DELETE FROM local WHERE key = 'waiting_since' OR key LIKE '${LEFT_OPEN.replace('_', '!_')}%' ESCAPE '!'`);
      }
      return null;
    }
    return { schema: SCHEMA, store: local.store ?? null, since: Number(local.since ?? 0), changes };
  });
}

/** Stores a page with its number, and marks as sent what has not changed since. Tells if there is more, and if a row here changed. */
async function takeIn(db: Db, now: () => number, request: SyncRequest, reply: unknown): Promise<{ more: boolean; hasNews: boolean }> {
  if (!isObject(reply)) throw new SyncError('server');
  const { store, next, changes, more } = reply as Partial<SyncReply>;
  if (typeof store !== 'string' || store === '' || (request.store !== null && store !== request.store)
    || !Number.isSafeInteger(next) || next! < request.since || typeof more !== 'boolean') throw new SyncError('server');
  // All checked before the transaction, so that a set logged meanwhile waits less.
  const received = await readChanges(db, changes);
  // Without a higher number the same page would come for ever.
  if ((more || received.length > 0) && next === request.since) throw new SyncError('server');
  const sent = await readChanges(db, request.changes);
  const hasNews = await db.transaction(async (tx) => {
    // The online store has the rows of the request too. One edited since then is newer, and stays unsent.
    let written = 0;
    for (const { table, rows, columns } of [...sent, ...received]) {
      const { added, updated } = await writeRows(tx, table, rows, columns, 0);
      written += added + updated;
    }
    // Here, so that nothing in between sees it ended.
    if (written > 0) await goOn(tx, now());
    await setLocal(tx, 'store', store);
    await setLocal(tx, 'since', next!);
    return written > 0;
  });
  return { more, hasNews };
}

/** Starts over with a store that has not got this device's rows. */
function startOver(db: Db, store: string): Promise<void> {
  return db.transaction(async (tx) => {
    for (const table of TABLES) await tx.run(`UPDATE "${table}" SET dirty = 1`);
    await setLocal(tx, 'store', store);
    await setLocal(tx, 'since', 0);
  });
}

async function syncAll(db: Db, deps: SyncDeps): Promise<void> {
  let hasNews = false;
  try {
    await syncPages(db, deps, () => { hasNews = true; });
  } finally {
    if (hasNews) deps.onReceived?.();
  }
}

async function syncPages(db: Db, deps: SyncDeps, onNews: () => void): Promise<void> {
  let startedOver = false;
  let received = false;
  for (;;) {
    const request = await nextRequest(db, deps.now, received, onNews);
    if (!request) return;
    const { status, reply } = await ask(deps, '/api/sync', request);
    if (status === 200) {
      const page = await takeIn(db, deps.now, request, reply);
      if (page.hasNews) onNews();
      received = !page.more;
      continue;
    }
    const { error, store } = isObject(reply) ? reply : {};
    if (status === 409 && (error === 'old app' || error === 'old store')) throw new SyncError(error);
    // The id can be the one known already, when the store was put back to an earlier time. Once is enough:
    // a store that says so again would keep this going for ever.
    if (status !== 409 || error !== 'other store' || typeof store !== 'string' || store === '' || startedOver) {
      throw new SyncError('server');
    }
    await startOver(db, store);
    startedOver = true;
    received = false;
  }
}

/** Sends and receives until both sides are equal. Not to be run twice at a time: see `createSyncer`. */
export async function syncNow(db: Db, deps: SyncDeps): Promise<SyncResult> {
  try {
    await syncAll(db, deps);
    return { ok: true };
  } catch (error) {
    if (error instanceof SyncError) return { ok: false, reason: error.reason };
    throw error;
  }
}

type Missing = 'offline' | 'no store' | 'no key' | 'key' | 'server';

/** Whether an online store is at the address, or what is missing. For before a key is sent there: this sends none. */
export async function findStore(deps: Asked): Promise<Missing | null> {
  let status: number;
  let error: unknown;
  try {
    const answer = await request(deps, '/api/copies', null);
    status = answer.status;
    error = (JSON.parse(answer.text) as { error?: unknown } | null)?.error;
  } catch (problem) {
    // What cannot be read is a page of something else.
    return problem instanceof SyncError ? 'offline' : 'no store';
  }
  if (status === 401 && error === 'key') return null;
  if (status === 503 && error === 'not set up') return 'no key';
  return status === 500 && error === 'server' ? 'server' : 'no store';
}

/** What is missing before the store that `findStore` found can be used with this key. It sends no data and writes nothing. */
export async function checkKey(deps: SyncDeps): Promise<Missing | null> {
  try {
    const { status, reply } = await ask(deps, '/api/copies');
    if (status === 200 && Array.isArray(reply)) return null;
    return isObject(reply) && reply.error === 'server' ? 'server' : 'no store';
  } catch (error) {
    if (!(error instanceof SyncError)) throw error;
    return error.reason === 'offline' || error.reason === 'key' ? error.reason : 'no store';
  }
}

/** The weekly copies, newest first. Throws a SyncError if the online store cannot be used. */
export async function listCopies(deps: SyncDeps): Promise<CopyInfo[]> {
  const { status, reply } = await ask(deps, '/api/copies');
  const isCopy = (copy: unknown) => isObject(copy) && Number.isSafeInteger(copy.id) && Number.isSafeInteger(copy.taken_at);
  if (status !== 200 || !Array.isArray(reply) || !reply.every(isCopy)) throw new SyncError('server');
  return reply as CopyInfo[];
}

/** `lastBackup` is when everything was last sent and received. */
export function backupStatus(
  db: Db, now: number,
): Promise<{ lastBackup: number | null; waiting: number; warn: boolean }> {
  return db.transaction(async (tx) => {
    const local = await readLocal(tx);
    const lastBackup = timeOf(local.last_sync, now);
    const waitingSince = timeOf(local.waiting_since, now);
    // Library exercises and FitNotes rows are dated 0, which says nothing about how long they have waited.
    const { waiting, oldest } = await waitingRows(tx, now, waitingSince);
    // Without a complete sync yet, the wait starts at the first try: imported rows can be years old.
    const since = lastBackup ?? waitingSince ?? Infinity;
    const warn = oldest !== null && now - Math.max(oldest, since) >= WARN_AFTER;
    return { lastBackup, waiting, warn };
  });
}

/**
 * Brings back the rows of a weekly copy that are deleted or missing now, and tells how many. They still have to
 * be sent. Throws a SyncError, with nothing brought back, if the online store cannot be used.
 */
export async function restoreCopy(db: Db, deps: SyncDeps, copyId: number): Promise<number> {
  // A device that is behind would take rows for missing, and replace later versions of them.
  await syncAll(db, deps);

  const changes: unknown[] = [];
  let after: string | null = '';
  while (after !== null) {
    const { status, reply } = await ask(deps, `/api/copies/${copyId}?after=${encodeURIComponent(after)}`);
    if (status !== 200 || !isObject(reply)) throw new SyncError('server');
    const { changes: page, next } = reply as Partial<CopyReply>;
    if (!Array.isArray(page) || (next !== null && (typeof next !== 'string' || next === after || page.length === 0))) {
      throw new SyncError('server');
    }
    for (const change of page) changes.push(change);
    after = next;
  }

  const copied = await readChanges(db, changes);
  return db.transaction(async (tx) => {
    const store = newStore(tx, deps.now);
    let restored = 0;
    for (const { table, rows } of copied) {
      const live = new Set(
        (await tx.all<{ id: string }>(`SELECT id FROM "${table}" WHERE deleted = 0`)).map(({ id }) => id));
      for (const row of rows) {
        if (row.deleted || live.has(row.id)) continue;
        await store.put(table, row);
        restored++;
      }
    }
    return restored;
  });
}
