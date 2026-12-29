// Sends what changed on this device to the online store, and takes in what changed on others.
import { MAX_DATA, PAGE } from '../../server/src/shared';
import type { Change, CopyReply, SyncReply, SyncRequest } from '../../server/src/shared';
import type { Db } from './db';
import { machineGroups } from './machines';
import { SCHEMA, TABLES } from './schema';
import { createStore } from './store';
import type { Store } from './store';
import { BadBackupError, checkRows, dataOf, writeRows } from './transfer';
import type { Row } from './transfer';
import { columnsOf } from './values';
import type { Column } from './values';

type Reason = 'offline' | 'key' | 'old app' | 'server';
export type SyncResult = { ok: true } | { ok: false; reason: Reason };

/** `url` is the start of the online store's address, such as https://example.com. */
export interface SyncDeps { fetch: typeof fetch; url: string; key: string; now(): number }

/** Why the online store could not be used. */
export class SyncError extends Error {
  constructor(readonly reason: Reason) {
    super(`The online backup could not be reached: ${reason}`);
  }
}

const REPLY_TIME = 60_000;                       // ms to wait for a whole reply
const WARN_AFTER = 7 * 86_400_000;

// What the table `local` holds. `waiting_since` is when a sync first found unsent rows, until one is complete.
type LocalKey = 'store' | 'since' | 'last_sync' | 'waiting_since';

async function readLocal(db: Db): Promise<Partial<Record<LocalKey, string>>> {
  const rows = await db.all<{ key: LocalKey; value: string }>('SELECT key, value FROM local');
  return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
}

const setLocal = (db: Db, key: LocalKey, value: string | number): Promise<void> =>
  db.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [key, String(value)]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

async function ask(deps: SyncDeps, path: string, body?: SyncRequest): Promise<{ status: number; reply: unknown }> {
  // A browser refuses to run its fetch as a method of another object.
  const { fetch, url, key } = deps;
  // Such a key cannot be put in a header, and would look like having no network.
  if (!/^[\x21-\x7e]+$/.test(key)) throw new SyncError('key');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REPLY_TIME);
  let status: number;
  let text: string;
  try {
    const response = await fetch(url + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: controller.signal,
    });
    status = response.status;
    text = await response.text();
  } catch {
    throw new SyncError('offline');
  } finally {
    clearTimeout(timer);
  }
  if (status === 401) throw new SyncError('key');
  try {
    return { status, reply: JSON.parse(text) };
  } catch {
    throw new SyncError('server');               // such as the login page of a Wi-Fi network
  }
}

type Received = { table: string; columns: Column[]; rows: Row[] }[];

/** The rows of a reply by table, checked as an import is. One bad row refuses them all. */
async function readChanges(db: Db, changes: unknown): Promise<Received> {
  if (!Array.isArray(changes)) throw new SyncError('server');
  const byTable = new Map<string, unknown[]>();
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
    if (rows) rows.push(row);
    else byTable.set(table, [row]);
  }

  const received: Received = [];
  for (const [table, rows] of byTable) {
    const columns = await columnsOf(db, table);
    try {
      received.push({ table, columns, rows: checkRows(table, rows, columns) });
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

const unsentRows = TABLES.map((table) => `SELECT updated_at FROM "${table}" WHERE dirty = 1`).join(' UNION ALL ');

/** How many rows are unsent, and when the oldest changed. Rows of no known time count from `undated`. */
async function waitingRows(db: Db, undated: number | null): Promise<{ waiting: number; oldest: number | null }> {
  const [found] = await db.all<{ waiting: number; oldest: number | null }>(
    `SELECT COUNT(*) AS waiting, MIN(CASE updated_at WHEN 0 THEN ? ELSE updated_at END) AS oldest
     FROM (${unsentRows})`, [undated]);
  return found;
}

/** Brings back deleted machines that a set was logged on after the deletion, or it would not be seen. */
async function reviveMachines(db: Db, store: Store): Promise<void> {
  const deleted = await db.all<{ id: string; updated_at: number }>(
    'SELECT id, updated_at FROM machines WHERE deleted = 1');
  if (deleted.length === 0) return;
  const lastSets = new Map((await db.all<{ id: string; at: number | null }>(
    `SELECT s.machine_id AS id, MAX(s.logged_at) AS at FROM sets s JOIN workouts w ON w.id = s.workout_id
     WHERE s.deleted = 0 AND w.deleted = 0 AND s.machine_id IS NOT NULL GROUP BY s.machine_id`))
    .map(({ id, at }) => [id, at ?? 0]));
  const groups = await machineGroups(db);
  for (const { id, updated_at } of deleted) {
    // A deleted machine also hides the sets of those merged into it.
    const group = groups.get(id)!;
    const machines = group.end.id === id ? group.machines : [{ id }];
    if (machines.some((machine) => (lastSets.get(machine.id) ?? 0) > updated_at)) await store.put('machines', { id });
  }
}

const newStore = (db: Db, now: () => number): Store =>
  createStore(db, { now, newId: () => { throw new Error('A synced row has no id'); } });

/** What to send next, or null when all is done. `received` tells that the online store has nothing more. */
function nextRequest(db: Db, now: () => number, received: boolean): Promise<SyncRequest | null> {
  return db.transaction(async () => {
    // Only now, since the set, its workout and the machine can come in different pages.
    if (received) await reviveMachines(db, newStore(db, now));
    const changes = await unsent(db);
    const { waiting } = await waitingRows(db, null);
    const local = await readLocal(db);
    if (waiting > 0 && local.waiting_since === undefined) await setLocal(db, 'waiting_since', now());
    if (received && changes.length === 0) {
      // With a row that could not be sent, the backup is not complete.
      if (waiting === 0) {
        await setLocal(db, 'last_sync', now());
        await db.run("DELETE FROM local WHERE key = 'waiting_since'");
      }
      return null;
    }
    return { schema: SCHEMA, store: local.store ?? null, since: Number(local.since ?? 0), changes };
  });
}

/** Stores a page with its number, and marks as sent what has not changed since. Tells if there is more. */
async function takeIn(db: Db, request: SyncRequest, reply: unknown): Promise<boolean> {
  if (!isObject(reply)) throw new SyncError('server');
  const { store, next, changes, more } = reply as Partial<SyncReply>;
  if (typeof store !== 'string' || store === '' || (request.store !== null && store !== request.store)
    || !Number.isSafeInteger(next) || next! < request.since || typeof more !== 'boolean') throw new SyncError('server');
  await db.transaction(async () => {
    const received = await readChanges(db, changes);
    // Without a higher number the same page would come for ever.
    if ((more || received.length > 0) && next === request.since) throw new SyncError('server');
    // The online store has the rows of the request too. One edited since then is newer, and stays unsent.
    for (const { table, rows, columns } of [...await readChanges(db, request.changes), ...received]) {
      await writeRows(db, table, rows, columns, 0);
    }
    await setLocal(db, 'store', store);
    await setLocal(db, 'since', next!);
  });
  return more;
}

/** Starts over with a store that has not got this device's rows. */
function startOver(db: Db, store: string): Promise<void> {
  return db.transaction(async () => {
    for (const table of TABLES) await db.run(`UPDATE "${table}" SET dirty = 1`);
    await setLocal(db, 'store', store);
    await setLocal(db, 'since', 0);
  });
}

async function syncAll(db: Db, deps: SyncDeps): Promise<void> {
  let startedOver = false;
  let received = false;
  for (;;) {
    const request = await nextRequest(db, deps.now, received);
    if (!request) return;
    const { status, reply } = await ask(deps, '/api/sync', request);
    if (status === 200) {
      received = !await takeIn(db, request, reply);
      continue;
    }
    const { error, store } = isObject(reply) ? reply : {};
    if (status === 409 && error === 'old app') throw new SyncError('old app');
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

/** `lastBackup` is when everything was last sent and received. */
export function backupStatus(
  db: Db, now: number,
): Promise<{ lastBackup: number | null; waiting: number; warn: boolean }> {
  return db.transaction(async () => {
    const local = await readLocal(db);
    const lastBackup = local.last_sync === undefined ? null : Number(local.last_sync);
    // Library exercises and FitNotes rows are dated 0, which says nothing about how long they have waited.
    const { waiting, oldest } = await waitingRows(
      db, local.waiting_since === undefined ? null : Number(local.waiting_since));
    const warn = oldest !== null && now - Math.max(oldest, lastBackup ?? 0) >= WARN_AFTER;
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

  return db.transaction(async () => {
    const store = newStore(db, deps.now);
    let restored = 0;
    for (const { table, rows } of await readChanges(db, changes)) {
      const live = new Set(
        (await db.all<{ id: string }>(`SELECT id FROM "${table}" WHERE deleted = 0`)).map(({ id }) => id));
      for (const row of rows) {
        if (row.deleted || live.has(row.id)) continue;
        await store.put(table, row);
        restored++;
      }
    }
    return restored;
  });
}
