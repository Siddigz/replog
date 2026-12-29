// The online store: keeps the latest version of every row, for the owner's devices only.
// Row work is done in SQL, since the free plan gives a request 10 ms of processor time.
import type { D1Database, D1PreparedStatement, ScheduledController } from '@cloudflare/workers-types';
import { TABLES } from '../../src/data/schema';
import { MAX_DATA, PAGE } from './shared';
import type { Change, CopyInfo, CopyReply, SyncReply, SyncRequest } from './shared';

interface Env { DB: D1Database; KEY_HASH?: string }

const COPIES = 8;
const MAX_PARAMETER = 1_000_000;                 // characters; D1 takes at most 2 MB in one value

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
const badRequest = (): Response => reply({ error: 'bad request' }, 400);
const notFound = (): Response => reply({ error: 'not found' }, 404);

async function hasKey(request: Request, keyHash: string): Promise<boolean> {
  const key = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
  // Every byte is compared, so that the time taken tells nothing.
  let different = 0;
  digest.forEach((byte, i) => { different |= byte ^ parseInt(keyHash.slice(i * 2, i * 2 + 2), 16); });
  return key !== '' && different === 0;
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isWhole = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

function isChange(value: unknown): value is Change {
  if (!isObject(value)) return false;
  const { table, id, updated_at, deleted, data } = value;
  if (typeof id !== 'string' || id === '' || !isWhole(updated_at) || (deleted !== 0 && deleted !== 1)) return false;
  if (!TABLES.includes(table as string)) return false;
  // Only ASCII, or this database and the app could pick different winners of a tie.
  if (typeof data !== 'string' || data.length > MAX_DATA || !/^[\x00-\x7f]*$/.test(data)) return false;
  const row = parsed(data);
  return isObject(row) && row.id === id && row.updated_at === updated_at && row.deleted === deleted;
}

function isSyncRequest(value: unknown): value is SyncRequest {
  return isObject(value) && isWhole(value.schema) && value.schema > 0
    && (value.store === null || typeof value.store === 'string') && isWhole(value.since)
    && Array.isArray(value.changes) && value.changes.length <= PAGE && value.changes.every(isChange);
}

/** The changes as JSON lists, each short enough to be one value in a query. */
function inParts(changes: Change[]): string[] {
  const parts: string[][] = [];
  let length = Infinity;
  for (const { table, id, updated_at, deleted, data } of changes) {
    const text = JSON.stringify([table, id, updated_at, deleted, data]);
    if (length + text.length > MAX_PARAMETER) {
      parts.push([]);
      length = 0;
    }
    parts.at(-1)!.push(text);
    length += text.length + 1;
  }
  return parts.map((part) => `[${part.join(',')}]`);
}

// Holds for a request that may be answered. In each statement that stores something, so that a request that is
// refused stores nothing, whatever other requests arrive at the same time.
const ACCEPTED = 'EXISTS (SELECT 1 FROM store WHERE schema <= ?1 AND id = coalesce(?2, id) AND last >= ?3)';

const STORE_CHANGES = `
  INSERT INTO rows (table_name, id, updated_at, deleted, data, number)
  SELECT new.table_name, new.id, new.updated_at, new.deleted, new.data,
    (SELECT last FROM store) + row_number() OVER (ORDER BY new.place)
  FROM (
    SELECT key AS place, value ->> 0 AS table_name, value ->> 1 AS id, value ->> 2 AS updated_at,
      value ->> 3 AS deleted, value ->> 4 AS data
    FROM json_each(?4)
  ) AS new
  LEFT JOIN rows AS old ON old.table_name = new.table_name AND old.id = new.id
  WHERE ${ACCEPTED}
    AND (old.id IS NULL OR (new.updated_at, new.data) > (old.updated_at, old.data))
  -- For a row that is in the request twice.
  ON CONFLICT (table_name, id) DO UPDATE SET updated_at = excluded.updated_at, deleted = excluded.deleted,
    data = excluded.data, number = excluded.number
  WHERE (excluded.updated_at, excluded.data) > (rows.updated_at, rows.data)`;

const COUNT_CHANGES = `
  UPDATE store SET last = (SELECT max(number) FROM rows) WHERE last < (SELECT max(number) FROM rows)`;

type StoredRow = Omit<Change, 'table'> & { table_name: string; number: number };
const toChange = ({ table_name, id, updated_at, deleted, data }: StoredRow): Change =>
  ({ table: table_name, id, updated_at, deleted, data });

async function sync(db: D1Database, request: SyncRequest): Promise<Response> {
  const { schema, store: storeId, since, changes } = request;
  const accepted = [schema, storeId, since];
  const statements: D1PreparedStatement[] = [
    db.prepare(`UPDATE store SET schema = ?1 WHERE schema < ?1 AND ${ACCEPTED}`).bind(...accepted),
  ];
  for (const part of inParts(changes)) {
    statements.push(db.prepare(STORE_CHANGES).bind(...accepted, part), db.prepare(COUNT_CHANGES));
  }
  statements.push(
    db.prepare('SELECT id, last, schema FROM store'),
    db.prepare('SELECT * FROM rows WHERE number > ? ORDER BY number LIMIT ?').bind(since, PAGE + 1),
  );
  // One transaction: all of it happens, or none.
  const results = await db.batch(statements);

  const [store] = results.at(-2)!.results as { id: string; last: number; schema: number }[];
  if (schema < store.schema) return reply({ error: 'old app' }, 409);
  // A store that is behind the device was put back to an earlier time, and may be missing the device's rows.
  if ((storeId !== null && storeId !== store.id) || since > store.last) {
    return reply({ error: 'other store', store: store.id }, 409);
  }
  const rows = results.at(-1)!.results as StoredRow[];
  const page = rows.slice(0, PAGE);
  return reply({
    store: store.id, next: page.at(-1)?.number ?? since, changes: page.map(toChange), more: rows.length > PAGE,
  } satisfies SyncReply);
}

async function listCopies(db: D1Database): Promise<Response> {
  const { results } = await db.prepare('SELECT id, taken_at, rows FROM copies ORDER BY id DESC').all<CopyInfo>();
  return reply(results);
}

/** A page of a copy. `after` is the table and id of the last row before it, with a / between. */
async function readCopy(db: D1Database, copy: number, after: string): Promise<Response> {
  const slash = after.indexOf('/');
  if (after !== '' && slash < 0) return badRequest();
  const [found, page] = await db.batch([
    db.prepare('SELECT id FROM copies WHERE id = ?').bind(copy),
    db.prepare(`SELECT table_name, id, updated_at, deleted, data FROM copy_rows
      WHERE copy_id = ? AND (table_name, id) > (?, ?) ORDER BY table_name, id LIMIT ?`)
      .bind(copy, after.slice(0, Math.max(slash, 0)), after.slice(slash + 1), PAGE + 1),
  ]);
  if (found.results.length === 0) return notFound();
  const rows = page.results as StoredRow[];
  const changes = rows.slice(0, PAGE).map(toChange);
  const last = changes.at(-1);
  return reply({
    changes, next: last && rows.length > PAGE ? `${last.table}/${last.id}` : null,
  } satisfies CopyReply);
}

async function takeCopy(db: D1Database, now: number): Promise<void> {
  const oldest = `(SELECT id FROM copies ORDER BY id DESC LIMIT 1 OFFSET ${COPIES})`;
  await db.batch([
    db.prepare(`INSERT INTO copies (taken_at, rows, last) SELECT ?, (SELECT count(*) FROM rows), last FROM store
      WHERE last > coalesce((SELECT max(last) FROM copies), 0)`).bind(now),
    // Without a new copy the newest one already has its rows, and nothing is added.
    db.prepare(`INSERT INTO copy_rows (copy_id, table_name, id, updated_at, deleted, data)
      SELECT copy.id, rows.table_name, rows.id, rows.updated_at, rows.deleted, rows.data
      FROM (SELECT max(id) AS id FROM copies) AS copy, rows
      WHERE NOT EXISTS (SELECT 1 FROM copy_rows WHERE copy_id = copy.id)`),
    db.prepare(`DELETE FROM copy_rows WHERE copy_id <= ${oldest}`),
    db.prepare(`DELETE FROM copies WHERE id <= ${oldest}`),
  ]);
}

async function answer(request: Request, { DB, KEY_HASH = '' }: Env): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url);
  if (!pathname.startsWith('/api/')) return notFound();
  if (!/^[0-9a-f]{64}$/i.test(KEY_HASH)) return reply({ error: 'not set up' }, 503);
  if (!await hasKey(request, KEY_HASH)) return reply({ error: 'key' }, 401);

  if (request.method === 'POST' && pathname === '/api/sync') {
    const body = parsed(await request.text());
    return isSyncRequest(body) ? sync(DB, body) : badRequest();
  }
  if (request.method === 'GET') {
    if (pathname === '/api/copies') return listCopies(DB);
    const copy = /^\/api\/copies\/(\d{1,15})$/.exec(pathname)?.[1];
    if (copy) return readCopy(DB, Number(copy), searchParams.get('after') ?? '');
  }
  return notFound();
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await answer(request, env);
    } catch {
      // Not logged, since the error could quote a row.
      return reply({ error: 'server' }, 500);
    }
  },

  scheduled: (controller: ScheduledController, env: Env): Promise<void> => takeCopy(env.DB, controller.scheduledTime),
};
