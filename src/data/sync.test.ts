import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_DATA, PAGE } from '../../server/src/shared';
import type { Change, SyncReply, SyncRequest } from '../../server/src/shared';
import { HOME } from '../core/home';
import { chooseGym, listGyms } from '../view/gyms';
import { closeStaleWorkouts } from '../view/openWorkout';
import type { Db, SqlValue } from './db';
import { importFitnotes } from './fitnotes';
import { openNodeDb } from './nodeDb';
import { migrate, TABLES } from './schema';
import { createStore } from './store';
import type { Store } from './store';
import { backupStatus, checkKey, findStore, listCopies, restoreCopy, syncNow } from './sync';
import { exportJson, importJson } from './transfer';
import { watchDb } from './watchDb';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 0, 10);

let db: Db;
let store: Store;
let clock: number;

const newStore = (on: Db): Store => createStore(on, { now: () => clock, newId: () => 'made' });

async function emptyDb(): Promise<Db> {
  const made = openNodeDb();
  await migrate(made);
  return made;
}

beforeEach(async () => {
  clock = NOW;
  db = await emptyDb();
  store = newStore(db);
});
afterEach(() => { vi.useRealTimers(); });

type Early = Response | undefined;

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const otherStore = (id: string): Response => json({ error: 'other store', store: id }, 409);

/** A small online store in memory, with the rules of the real one. `before` can answer in its place. */
function fakeOnline(id = 'store1') {
  const online = {
    id,
    last: 0,
    rows: new Map<string, Change & { number: number }>(),
    requests: [] as SyncRequest[],
    before: null as ((request: SyncRequest) => Early | Promise<Early>) | null,
    after: null as (() => void | Promise<void>) | null,
    accept(changes: Change[]): void {
      for (const change of changes) {
        const key = `${change.table}/${change.id}`;
        const old = online.rows.get(key);
        if (old && (change.updated_at < old.updated_at
          || (change.updated_at === old.updated_at && change.data <= old.data))) continue;
        online.rows.set(key, { ...change, number: ++online.last });
      }
    },
    fetch: (async (url: string, init: RequestInit) => {
      expect(url).toBe('https://backup.test/api/sync');
      expect(init.method).toBe('POST');
      expect(init.redirect).toBe('error');
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer made-up-key');
      const request = JSON.parse(init.body as string) as SyncRequest;
      online.requests.push(request);
      const early = await online.before?.(request);
      if (early) return early;
      if ((request.store !== null && request.store !== online.id) || request.since > online.last) {
        return otherStore(online.id);
      }
      online.accept(request.changes);
      const newer = [...online.rows.values()].filter((row) => row.number > request.since)
        .sort((a, b) => a.number - b.number);
      const page = newer.slice(0, PAGE);
      await online.after?.();
      return json({
        store: online.id, next: page.at(-1)?.number ?? request.since,
        changes: page.map(({ number, ...change }) => change), more: newer.length > PAGE,
      } satisfies SyncReply);
    }) as unknown as typeof fetch,
  };
  return online;
}
type Online = ReturnType<typeof fakeOnline>;

const deps = (fetcher: typeof fetch) => ({
  fetch: fetcher, url: 'https://backup.test', key: 'made-up-key', now: () => clock,
});
const sync = (online: Online, on: Db = db) => syncNow(on, deps(online.fetch));

const one = async (table: string, id: string, of: Db = db): Promise<Record<string, SqlValue> | undefined> =>
  (await of.all<Record<string, SqlValue>>(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0];
const local = (of: Db = db) => of.all('SELECT * FROM local ORDER BY key');
const dirtyIds = async (table: string): Promise<string[]> =>
  (await db.all<{ id: string }>(`SELECT id FROM ${table} WHERE dirty = 1 ORDER BY id`)).map(({ id }) => id);

async function everything(of: Db = db): Promise<unknown> {
  const found: Record<string, unknown[]> = {};
  for (const table of TABLES) found[table] = await of.all(`SELECT * FROM ${table} ORDER BY id`);
  return found;
}

function change(table: string, row: Record<string, SqlValue>): Change {
  const data = JSON.stringify(Object.fromEntries(Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1))));
  return { table, id: row.id as string, updated_at: row.updated_at as number, deleted: row.deleted as 0 | 1, data };
}
const gym = (id: string, more: Record<string, SqlValue> = {}): Change =>
  change('gyms', { id, updated_at: NOW, deleted: 0, name: id, lat: null, lon: null, ...more });

/** Logs a set at many moments from when a reply arrives, and expects every one to be kept. */
async function keepsSets(work: (whileRead: (body: string) => Response) => Promise<void>): Promise<void> {
  await store.put('exercises', { id: 'e', name: 'e', kind: 'barbell' });
  await store.put('workouts', { id: 'w', date: '2026-01-10', started_at: NOW });
  let sets = 0;
  const logging = createStore(db, { now: () => clock, newId: () => `set-${++sets}` });
  const lost: number[] = [];
  for (let steps = 0; steps < 60; steps++) {
    let logged: Promise<string> | undefined;
    await work((body) => {
      logged = (async () => {
        for (let i = 0; i < steps; i++) await null;
        return logging.logSet({
          workoutId: 'w', exerciseId: 'e', machineId: null, weight: 100, unit: 'lb', reps: 5, seconds: null,
          suggestedReps: null,
        });
      })();
      // The text is ready at once, so that the steps cover the reading of it.
      return { status: 200, text: async () => body } as Response;
    });
    const id = await logged!.catch(() => 'failed');
    if (!await one('sets', id)) lost.push(steps);
  }
  expect(lost).toEqual([]);
}

describe('syncNow', () => {
  it('sends unsent rows and then has nothing waiting', async () => {
    await store.put('gyms', { id: 'a', name: 'Café 💪' });
    const online = fakeOnline();
    expect(await sync(online)).toEqual({ ok: true });
    expect(online.requests[0]).toEqual({
      schema: 1, store: null, since: 0,
      changes: [{
        table: 'gyms', id: 'a', updated_at: NOW, deleted: 0,
        data: `{"deleted":0,"id":"a","lat":null,"lon":null,"name":"Caf\\u00e9 \\ud83d\\udcaa","updated_at":${NOW}}`,
      }],
    });
    expect(await dirtyIds('gyms')).toEqual([]);

    online.requests = [];
    expect(await sync(online)).toEqual({ ok: true });
    expect(online.requests).toEqual([{ schema: 1, store: 'store1', since: 1, changes: [] }]);
  });

  it('sends and receives over 1,200 rows in pages, and a new device ends equal', async () => {
    await db.transaction(async (tx) => {
      const inside = newStore(tx);
      for (let i = 0; i < 1201; i++) await inside.put('gyms', { id: `g${i}`, name: `é${i}` });
      await inside.put('visits', { id: 'v', gym_id: 'g1', arrived_at: 5 });
      await inside.remove('gyms', 'g7');
    });
    const online = fakeOnline();
    expect(await sync(online)).toEqual({ ok: true });
    expect(online.rows.size).toBe(1202);
    expect(Math.max(...online.requests.map(({ changes }) => changes.length))).toBe(PAGE);

    const other = await emptyDb();
    expect(await sync(online, other)).toEqual({ ok: true });
    expect(await exportJson(other)).toBe(await exportJson(db));
    expect((await backupStatus(other, clock)).waiting).toBe(0);
  });

  it('never uses the network inside a transaction', async () => {
    let depth = 0;
    const watching: Db = {
      ...db,
      transaction: (work) => db.transaction(async (tx) => {
        depth++;
        try { return await work(tx); } finally { depth--; }
      }),
    };
    await store.put('gyms', { id: 'a', name: 'a' });
    const online = fakeOnline();
    const depths: number[] = [];
    online.before = () => { depths.push(depth); return undefined; };
    expect(await sync(online, watching)).toEqual({ ok: true });
    expect(depths).toEqual([0]);
  });

  it('calls fetch without an object, as a browser demands', async () => {
    const online = fakeOnline();
    let self: unknown = 'not called';
    const strict = function (this: unknown, ...args: Parameters<typeof fetch>) {
      self = this;
      return online.fetch(...args);
    } as typeof fetch;
    await syncNow(db, deps(strict));
    expect(self).toBeUndefined();
  });

  it('sends a row again that was edited while its upload was on the way', async () => {
    await store.put('gyms', { id: 'a', name: 'first' });
    await store.put('gyms', { id: 'b', name: 'b' });
    const online = fakeOnline();
    online.after = async () => {
      online.after = null;
      await store.put('gyms', { id: 'a', name: 'second' });
    };
    expect(await sync(online)).toEqual({ ok: true });
    expect(online.requests.map(({ changes }) => changes.map(({ id }) => id))).toEqual([['a', 'b'], ['a']]);
    expect(online.rows.get('gyms/a')!.data).toContain('second');
    expect(await one('gyms', 'a')).toMatchObject({ name: 'second', dirty: 0 });
  });

  it('sends the same again after a lost reply, and nothing changes twice', async () => {
    await store.put('gyms', { id: 'a', name: 'a' });
    const online = fakeOnline();
    online.after = () => { throw new TypeError('connection lost'); };
    expect(await sync(online)).toEqual({ ok: false, reason: 'offline' });
    expect(await dirtyIds('gyms')).toEqual(['a']);
    online.after = null;
    expect(await sync(online)).toEqual({ ok: true });
    expect(online.requests[1]).toEqual(online.requests[0]);
    expect(online.last).toBe(1);
    expect(await dirtyIds('gyms')).toEqual([]);
  });

  it('writes a received row that wins, as already sent', async () => {
    await store.put('gyms', { id: 'later', name: 'old' });
    await store.put('gyms', { id: 'tie', name: 'a' });
    const online = fakeOnline();
    online.accept([gym('later', { updated_at: NOW + 1, name: 'new' }), gym('tie', { name: 'b' }), gym('added')]);
    expect(await sync(online)).toEqual({ ok: true });
    expect(await one('gyms', 'later')).toMatchObject({ name: 'new', updated_at: NOW + 1, dirty: 0 });
    expect(await one('gyms', 'tie')).toMatchObject({ name: 'b', dirty: 0 });
    expect(await one('gyms', 'added')).toMatchObject({ dirty: 0 });
  });

  it('leaves a local row that wins alone, and its mark', async () => {
    const online = fakeOnline();
    online.accept([gym('later', { updated_at: NOW - 1, name: 'old' }), gym('tie', { name: 'a' })]);
    // Edited while the reply is on the way, so that their own upload does not clear the marks.
    online.after = async () => {
      online.after = null;
      await store.put('gyms', { id: 'later', name: 'new' });
      await store.put('gyms', { id: 'tie', name: 'b' });
    };
    let marked: string[] = [];
    online.before = async () => {
      marked = await dirtyIds('gyms');
      return undefined;
    };
    expect(await sync(online)).toEqual({ ok: true });
    expect(marked).toEqual(['later', 'tie']);
    expect(await one('gyms', 'later')).toMatchObject({ name: 'new' });
    expect(await one('gyms', 'tie')).toMatchObject({ name: 'b' });
    expect(online.rows.get('gyms/tie')!.data).toContain('"b"');
  });

  it.each<[string, (reply: SyncReply) => unknown]>([
    ['a bad value', (r) => ({ ...r, changes: [gym('x'), gym('bad', { lat: 91 })] })],
    ['no higher number', (r) => ({ ...r, next: 0 })],
    ['no list of changes', (r) => ({ ...r, changes: undefined })],
  ])('keeps a set logged while a reply with %s is read', async (_, spoil) => {
    const body = JSON.stringify(spoil({ store: 'store1', next: 2, changes: [gym('x')], more: false }));
    await keepsSets(async (whileRead) => {
      const online = fakeOnline();
      online.before = () => whileRead(body);
      expect(await sync(online)).toEqual({ ok: false, reason: 'server' });
    });
  });

  it('clears the mark of a row that arrives equal', async () => {
    const online = fakeOnline();
    online.accept([gym('a')]);
    online.after = async () => {
      online.after = null;
      await store.put('gyms', { id: 'a', name: 'a' });
    };
    expect(await sync(online)).toEqual({ ok: true });
    expect(online.requests).toHaveLength(1);
    expect(await dirtyIds('gyms')).toEqual([]);
  });

  it.each<[string, (reply: SyncReply) => unknown]>([
    ['a bad value', (r) => ({ ...r, changes: [gym('x'), gym('bad', { lat: 91 })] })],
    ['text over the limit', (r) => ({ ...r, changes: [gym('x'), gym('bad', { name: 'x'.repeat(2001) })] })],
    ['a missing column', (r) => ({ ...r, changes: [gym('x'), change('gyms', { id: 'b', updated_at: 1, deleted: 0 })] })],
    ['an unknown table', (r) => ({ ...r, changes: [gym('x'), { ...gym('b'), table: 'local' }] })],
    ['data that is not JSON', (r) => ({ ...r, changes: [gym('x'), { ...gym('b'), data: '{' }] })],
    ['data of another id', (r) => ({ ...r, changes: [gym('x'), { ...gym('b'), id: 'c' }] })],
    ['data of another time', (r) => ({ ...r, changes: [gym('x'), { ...gym('b'), updated_at: 3 }] })],
    ['no list of changes', (r) => ({ ...r, changes: undefined })],
    ['no store', (r) => ({ ...r, store: undefined })],
    ['no number', (r) => ({ ...r, next: null })],
    ['a number that goes back', (r) => ({ ...r, next: -1 })],
    ['more to come but no progress', (r) => ({ ...r, next: 0, changes: [], more: true })],
    ['nothing in it', () => null],
  ])('changes nothing after a reply with %s', async (_, spoil) => {
    await store.put('gyms', { id: 'a', name: 'a' });
    const before = await everything();
    const online = fakeOnline();
    online.before = () => json(spoil({ store: 'store1', next: 2, changes: [gym('x')], more: false }));
    expect(await sync(online)).toEqual({ ok: false, reason: 'server' });
    expect(await everything()).toEqual(before);
    expect(await backupStatus(db, clock)).toMatchObject({ lastBackup: null, waiting: 1 });
    expect(online.requests).toHaveLength(1);

    online.before = null;
    expect(await sync(online)).toEqual({ ok: true });
    expect(online.requests[1]).toEqual(online.requests[0]);
  });

  it.each<[string, () => Response, string]>([
    ['a wrong key', () => json({ error: 'key' }, 401), 'key'],
    ['an old app', () => json({ error: 'old app' }, 409), 'old app'],
    ['an old store', () => json({ error: 'old store' }, 409), 'old store'],
    ['a server error', () => json({ error: 'server' }, 500), 'server'],
    ['a store not set up', () => json({ error: 'not set up' }, 503), 'server'],
    ['a refused request', () => json({ error: 'bad request' }, 400), 'server'],
    ['another conflict', () => json({}, 409), 'server'],
    ['a page of a Wi-Fi login', () => new Response('<html>'), 'server'],
    ['no network', () => { throw new TypeError('failed'); }, 'offline'],
  ])('changes nothing after %s', async (_, answer, reason) => {
    await store.put('gyms', { id: 'a', name: 'a' });
    const before = await everything();
    const online = fakeOnline();
    online.before = answer;
    expect(await sync(online)).toEqual({ ok: false, reason });
    expect(await everything()).toEqual(before);
    expect(online.requests).toHaveLength(1);
  });

  it.each(['', 'two words', 'clé'])('does not send the key %j, which cannot be right', async (key) => {
    const online = fakeOnline();
    expect(await syncNow(db, { ...deps(online.fetch), key })).toEqual({ ok: false, reason: 'key' });
    expect(online.requests).toEqual([]);
  });

  it('gives up on a reply that never comes', async () => {
    vi.useFakeTimers();
    const silent = ((_: string, { signal }: RequestInit) => new Promise((_resolve, reject) => {
      signal!.addEventListener('abort', () => reject(new Error('aborted')));
    })) as unknown as typeof fetch;
    const result = syncNow(db, deps(silent));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await result).toEqual({ ok: false, reason: 'offline' });
  });

  it('keeps the pages stored before a failure and goes on from there', async () => {
    const online = fakeOnline();
    online.accept(Array.from({ length: PAGE + 1 }, (_, i) => gym(`g${i}`)));
    online.before = ({ since }) => (since > 0 ? json({}, 500) : undefined);
    expect(await sync(online)).toEqual({ ok: false, reason: 'server' });
    expect((await backupStatus(db, clock)).lastBackup).toBeNull();
    online.before = null;
    expect(await sync(online)).toEqual({ ok: true });
    expect(online.requests.map(({ since }) => since)).toEqual([0, PAGE, PAGE]);
    expect(await db.all('SELECT COUNT(*) AS n FROM gyms')).toEqual([{ n: PAGE + 1 }]);
  });

  it('stores nothing of a page, nor its number, when writing fails part way', async () => {
    const online = fakeOnline();
    online.accept(Array.from({ length: 200 }, (_, i) => gym(`g${i}`)));
    let inserts = 0;
    const failing = watchDb(db, ({ sql }) => {
      if (sql.includes('INTO "gyms"') && ++inserts > 1) throw new Error('disk full');
    });
    await expect(sync(online, failing)).rejects.toThrow('disk full');
    expect(await db.all('SELECT * FROM gyms')).toEqual([]);
    expect(await sync(online)).toEqual({ ok: true });
    expect(online.requests[1].since).toBe(0);
  });

  describe('with another store', () => {
    it('sends everything again when the store was made anew, and deletes nothing', async () => {
      await store.put('gyms', { id: 'a', name: 'a' });
      await store.put('visits', { id: 'v', gym_id: 'a', arrived_at: 5 });
      await sync(fakeOnline());
      const before = await exportJson(db);
      const anew = fakeOnline('store2');
      expect(await sync(anew)).toEqual({ ok: true });
      expect([...anew.rows.keys()]).toEqual(['gyms/a', 'visits/v']);
      expect(await exportJson(db)).toBe(before);
      expect(anew.requests.map((r) => [r.store, r.since])).toEqual([['store1', 2], ['store2', 0]]);
      expect((await backupStatus(db, clock)).waiting).toBe(0);
    });

    it('sends everything again when the same store was put back to an earlier time', async () => {
      await store.put('gyms', { id: 'a', name: 'a' });
      const online = fakeOnline();
      await sync(online);
      online.rows.clear();
      online.last = 0;
      expect(await sync(online)).toEqual({ ok: true });
      expect([...online.rows.keys()]).toEqual(['gyms/a']);
    });

    it.each([['the same store', () => 'store1'], ['ever new ones', (n: number) => `store${n}`]])(
      'gives up when it keeps hearing of %s, and works once that ends', async (_, idOf) => {
        await store.put('gyms', { id: 'a', name: 'a' });
        const online = fakeOnline();
        await sync(online);
        online.requests = [];
        online.before = () => otherStore(idOf(online.requests.length + 1));
        expect(await sync(online)).toEqual({ ok: false, reason: 'server' });
        expect(online.requests).toHaveLength(2);
        expect(await dirtyIds('gyms')).toEqual(['a']);
        online.before = null;
        expect(await sync(online)).toEqual({ ok: true });
        expect(await dirtyIds('gyms')).toEqual([]);
      });
  });

  describe('a row that cannot be sent', () => {
    it.each<[string, string]>([
      ['is too long for the store', 'x'.repeat(MAX_DATA)],
      ['would be refused by other devices', 'x'.repeat(2001)],
    ])('that %s does not hold back the others and keeps waiting', async (_, name) => {
      await db.transaction(async (tx) => {
        const inside = newStore(tx);
        // More of them than fit in one request.
        for (let i = 0; i <= PAGE; i++) await inside.put('gyms', { id: `a${i}`, name: 'a' });
        await inside.put('gyms', { id: 'z', name: 'z' });
      });
      await db.run("UPDATE gyms SET name = ? WHERE id <> 'z'", [name]);
      const online = fakeOnline();
      expect(await sync(online)).toEqual({ ok: true });
      expect([...online.rows.keys()]).toEqual(['gyms/z']);
      expect(online.requests).toHaveLength(1);
      expect(await backupStatus(db, clock)).toEqual({ lastBackup: null, waiting: PAGE + 1, warn: false });
      clock += 7 * DAY;
      expect(await sync(online)).toEqual({ ok: true });
      expect((await backupStatus(db, clock)).warn).toBe(true);
    });

    it('is never one that passes the checks', async () => {
      const longest = 'é'.repeat(2000);
      await store.put('machines', {
        id: longest, exercise_id: longest, name: longest, brand: longest, model: longest, note: longest,
        link_group: longest, merged_into: longest, unit: 'kg', step: 1.2345678901234567, step_unit: 'kg', plates: 1,
        empty_weight: 1.2345678901234567, empty_unit: 'kg',
      });
      const online = fakeOnline();
      expect(await sync(online)).toEqual({ ok: true });
      expect((await backupStatus(db, clock)).waiting).toBe(0);
    });
  });

  describe('a deleted machine', () => {
    /** This device logs a set at 100 ms, and another deletes the machine `m` at the given time. */
    async function deletedAt(at: number, setMachine = 'm'): Promise<Online> {
      await store.put('exercises', { id: 'e', name: 'e', kind: 'machine' });
      await store.put('machines', { id: 'm', exercise_id: 'e', name: 'Mine' });
      await store.put('machines', { id: 'joined', exercise_id: 'e', merged_into: 'm' });
      await store.put('workouts', { id: 'w', date: '2026-01-10', started_at: NOW });
      const online = fakeOnline();
      await sync(online);
      const other = await emptyDb();
      await sync(online, other);
      clock = NOW + at;
      await newStore(other).remove('machines', 'm');
      await sync(online, other);
      clock = NOW + 100;
      await store.put('sets', {
        id: 's', workout_id: 'w', exercise_id: 'e', machine_id: setMachine, position: 0, reps: 5, logged_at: clock,
      });
      clock = NOW + 1000;
      return online;
    }

    it.each(['m', 'joined'])('comes back when a set was logged on %s after the deletion', async (machine) => {
      const online = await deletedAt(50, machine);
      expect(await sync(online)).toEqual({ ok: true });
      expect(await one('machines', 'm')).toMatchObject({ deleted: 0, name: 'Mine', updated_at: NOW + 100, dirty: 0 });
      expect(online.rows.get('machines/m')!.deleted).toBe(0);
    });

    it.each([['before the deletion', 200], ['at the same moment', 100]])(
      'stays deleted when the set was logged %s', async (_, at) => {
        const online = await deletedAt(at);
        expect(await sync(online)).toEqual({ ok: true });
        expect(await one('machines', 'm')).toMatchObject({ deleted: 1 });
      });

    it.each(['m', 'joined'])('stays deleted here although a set on %s is dated in the future', async (machine) => {
      const online = await deletedAt(50, machine);
      await sync(online);
      await store.put('sets', { id: 's', logged_at: NOW + DAY });
      await store.remove('machines', 'm');
      expect(await sync(online)).toEqual({ ok: true });
      expect(await one('machines', 'm')).toMatchObject({ deleted: 1, updated_at: NOW + DAY });

      await store.put('sets', { id: 's', logged_at: NOW + DAY + 1 });
      expect(await sync(online)).toEqual({ ok: true });
      expect(await one('machines', 'm')).toMatchObject({ deleted: 0 });
    });

    it('stays deleted when the set is deleted too', async () => {
      const online = await deletedAt(50);
      await store.remove('sets', 's');
      expect(await sync(online)).toEqual({ ok: true });
      expect(await one('machines', 'm')).toMatchObject({ deleted: 1 });
    });
  });
});

describe('a workout moved to another gym', () => {
  it.each([['the phone that moved it', [0, 1, 0, 1]], ['the other phone', [1, 0, 1, 0]]])(
    'keeps what another phone logged at the old gym, when %s syncs first', async (_, order) => {
      const online = fakeOnline();
      await store.put('exercises', { id: 'press', name: 'Press', kind: 'machine' });
      await store.put('exercises', { id: 'row', name: 'Row', kind: 'machine' });
      await store.put('exercises', { id: 'bench', name: 'Bench', kind: 'barbell' });
      await store.put('machines', { id: 'red', exercise_id: 'row', name: 'Red' });
      for (const id of ['A', 'B']) await store.put('gyms', { id, name: id });
      await sync(online);
      const otherDb = await emptyDb();
      await sync(online, otherDb);
      let ids = 0;
      const [phone, other] = [db, otherDb].map((on) =>
        createStore(on, { now: () => clock, newId: () => `${on === db ? 'one' : 'two'}-${++ids}` }));
      const log = async (on: Store, workoutId: string, weight: number) => {
        clock += 1000;
        await on.put('workouts', { id: workoutId, gym_id: 'A', date: '2026-01-10', started_at: clock });
        for (const [exerciseId, machineId] of [['press', null], ['row', 'red'], ['bench', null]] as const) {
          await on.logSet({
            workoutId, exerciseId, machineId, weight, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
          });
        }
      };
      await log(other, 'right', 80);
      await log(phone, 'wrong', 100);
      await phone.moveWorkout('wrong', 'B');
      for (const turn of order) expect(await sync(online, [db, otherDb][turn])).toEqual({ ok: true });

      expect(await everything(otherDb)).toEqual(await everything());
      for (const on of [phone, other]) {
        for (const [gymId, weight] of [['A', 80], ['B', 100]] as const) {
          const machines = await on.machinesAt('press', gymId);
          expect(machines).toHaveLength(1);
          const history = await on.history({ exerciseId: 'press', machineId: machines[0].id }, 'lb');
          expect(history.map(({ sets }) => sets.map((set) => set.weight))).toEqual([[weight]]);
          expect((await on.availableAt(gymId)).map(({ id }) => id).sort()).toEqual(['bench', 'press', 'row']);
          expect((await on.machinesAt('row', gymId)).map(({ id }) => id)).toEqual(['red']);
        }
      }
      await log(phone, 'later', 90);
      expect(await phone.machinesAt('press', 'A')).toHaveLength(1);
    });

  it.each([['before it was hidden', 0], ['on a phone with a clock ahead', DAY]])(
    'does not bring back what was hidden when its last set was logged %s', async (_, ahead) => {
      const online = fakeOnline();
      await store.put('exercises', { id: 'press', name: 'Press', kind: 'machine' });
      await store.put('gyms', { id: 'A', name: 'A' });
      await store.put('workouts', { id: 'w', gym_id: 'A', date: '2026-01-10', started_at: clock });
      await store.logSet({
        workoutId: 'w', exerciseId: 'press', machineId: null, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
      });
      await store.put('sets', { id: 'made', logged_at: clock + ahead });
      clock += 1000;
      await store.hideAt('press', (await store.machinesAt('press', 'A'))[0].id, 'A');
      await sync(online);
      await sync(online);
      expect(await store.machinesAt('press', 'A')).toEqual([]);
      expect(await store.availableAt('A')).toEqual([]);
    });

  it.each(['press', 'bench'])('brings %s back when another phone logged it after it was hidden here', async (id) => {
    const online = fakeOnline();
    await store.put('exercises', { id, name: id, kind: id === 'bench' ? 'barbell' : 'machine' });
    await store.put('gyms', { id: 'A', name: 'A' });
    await store.put('workouts', { id: 'w', gym_id: 'A', date: '2026-01-10', started_at: clock });
    const log = (on: Store) => on.logSet({
      workoutId: 'w', exerciseId: id, machineId: null, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
    });
    await log(store);
    await sync(online);
    const otherDb = await emptyDb();
    await sync(online, otherDb);
    clock += 1000;
    await store.hideAt(id, (await store.machinesAt(id, 'A'))[0]?.id ?? null, 'A');
    clock += 1000;
    await log(createStore(otherDb, { now: () => clock, newId: () => 'later' }));
    await sync(online, otherDb);
    await sync(online);
    expect((await store.availableAt('A')).map((exercise) => exercise.id)).toEqual([id]);
    expect(await store.machinesAt(id, 'A')).toHaveLength(id === 'bench' ? 0 : 1);
  });
});

describe('Home on two phones', () => {
  it.each([[[0, 1, 0]], [[1, 0, 1]]])('is one place, with what each of them added (synced in the order %j)', async (order) => {
    const online = fakeOnline();
    const otherDb = await emptyDb();
    let ids = 0;
    const phones = [db, otherDb].map((on, i) => createStore(on, { now: () => clock, newId: () => `made-${i}-${++ids}` }));
    for (const [i, on] of phones.entries()) {
      for (const id of ['curl', 'dip', 'row']) {
        await on.put('exercises', { id, name: id, kind: id === 'row' ? 'cable' : 'other', everywhere: id === 'row' ? 0 : 1 });
      }
      clock += 1000;
      await chooseGym(on, HOME.id, clock);
      const workoutId = await on.put('workouts', { id: `w${i}`, gym_id: HOME.id, date: '2026-01-10', started_at: clock });
      for (const exerciseId of [['curl', 'dip'][i], 'row']) {
        await on.logSet({
          workoutId, exerciseId, machineId: null, weight: 20, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
        });
      }
    }
    for (const turn of order) expect(await sync(online, [db, otherDb][turn])).toEqual({ ok: true });
    expect(await everything(otherDb)).toEqual(await everything());
    for (const on of phones) {
      expect(await listGyms(on)).toEqual([HOME]);
      expect((await on.availableAt(HOME.id)).map(({ id }) => id).sort()).toEqual(['curl', 'dip', 'row']);
      expect(await on.machinesAt('row', HOME.id)).toHaveLength(1);
    }
  });
});

describe('a deleted set of a workout that moved', () => {
  it('comes back when another phone undid the deletion before the move', async () => {
    const online = fakeOnline();
    await store.put('exercises', { id: 'press', name: 'Press', kind: 'machine' });
    for (const id of ['A', 'B']) await store.put('gyms', { id, name: id });
    await store.put('workouts', { id: 'w', gym_id: 'A', date: '2026-01-10', started_at: clock });
    const setId = await createStore(db, { now: () => clock, newId: () => 'set' }).logSet({
      workoutId: 'w', exerciseId: 'press', machineId: null, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
    });
    clock += 1000;
    await store.remove('sets', setId);
    await sync(online);
    const otherDb = await emptyDb();
    await sync(online, otherDb);
    clock += 1000;
    await newStore(otherDb).put('sets', { id: setId });
    clock += 1000;
    await store.moveWorkout('w', 'B');
    expect(await one('sets', setId)).toMatchObject({ deleted: 1, machine_id: 'um|press|B' });

    for (const on of [db, otherDb, db]) expect(await sync(online, on)).toEqual({ ok: true });
    expect(await everything(otherDb)).toEqual(await everything());
    expect(await one('sets', setId)).toMatchObject({ deleted: 0 });
  });
});

describe('local bookkeeping', () => {
  it('is not exported, and importing a file does not touch it', async () => {
    await store.put('gyms', { id: 'a', name: 'a' });
    await sync(fakeOnline('secret-store'));
    const text = await exportJson(db);
    expect(Object.keys(JSON.parse(text).tables)).not.toContain('local');
    expect(text).not.toContain('secret-store');

    const before = await local();
    expect(before.length).toBeGreaterThan(0);
    const other = await emptyDb();
    clock += 5;
    await newStore(other).put('gyms', { id: 'b', name: 'b' });
    await importJson(db, await exportJson(other));
    expect(await local()).toEqual(before);
    await importJson(other, text);
    expect(await local(other)).toEqual([]);
  });
});

describe('backupStatus', () => {
  const offline = () => syncNow(db, deps((() => Promise.reject(new TypeError('offline'))) as typeof fetch));

  it('tells when the last complete sync was and how many rows wait', async () => {
    expect(await backupStatus(db, clock)).toEqual({ lastBackup: null, waiting: 0, warn: false });
    await store.put('gyms', { id: 'a', name: 'a' });
    await store.put('visits', { id: 'v', gym_id: 'a', arrived_at: 5 });
    expect(await backupStatus(db, clock)).toEqual({ lastBackup: null, waiting: 2, warn: false });
    clock += 5;
    await sync(fakeOnline());
    expect(await backupStatus(db, clock)).toEqual({ lastBackup: NOW + 5, waiting: 0, warn: false });
    clock += 5;
    await offline();
    expect((await backupStatus(db, clock)).lastBackup).toBe(NOW + 5);
  });

  it('warns once a change has waited 7 days', async () => {
    await store.put('gyms', { id: 'a', name: 'a' });
    await offline();
    expect((await backupStatus(db, NOW + 7 * DAY - 1)).warn).toBe(false);
    expect((await backupStatus(db, NOW + 7 * DAY)).warn).toBe(true);
  });

  it('does not trust a last sync from when the clock was ahead', async () => {
    clock = NOW + 365 * DAY;
    await store.put('gyms', { id: 'a', name: 'a' });
    await sync(fakeOnline());
    await store.put('gyms', { id: 'b', name: 'b' });
    await offline();
    clock = NOW;
    await store.put('gyms', { id: 'c', name: 'c' });
    expect(await backupStatus(db, clock)).toEqual({ lastBackup: null, waiting: 2, warn: false });
    await offline();
    expect((await backupStatus(db, NOW + 7 * DAY - 1)).warn).toBe(false);
    expect((await backupStatus(db, NOW + 7 * DAY)).warn).toBe(true);
    clock += 8 * DAY;
    await sync(fakeOnline());
    expect(await backupStatus(db, clock)).toEqual({ lastBackup: clock, waiting: 0, warn: false });
  });

  it('counts a workout that ended by itself from then, as on a phone that is alone', async () => {
    await store.put('exercises', { id: 'e', name: 'e', kind: 'barbell' });
    await store.put('workouts', { id: 'w', date: '2026-01-10', started_at: clock });
    await store.logSet({ workoutId: 'w', exerciseId: 'e', machineId: null, weight: 100, unit: 'lb', reps: 5, seconds: null, suggestedReps: null });
    await sync(fakeOnline());
    clock = NOW + 30 * DAY;
    await closeStaleWorkouts(store, clock);
    expect(await store.openWorkout()).toBeNull();
    expect(await store.wasLeftOpen('w')).toBe(true);
    expect(await store.get('workouts', 'w')).toMatchObject({ ended_at: NOW, updated_at: NOW + 1, dirty: 1 });
    expect((await backupStatus(db, clock)).warn).toBe(false);
    await offline();
    expect(await backupStatus(db, clock)).toEqual({ lastBackup: NOW, waiting: 1, warn: false });
    expect((await backupStatus(db, clock + 7 * DAY - 1)).warn).toBe(false);
    expect((await backupStatus(db, clock + 7 * DAY)).warn).toBe(true);
    // Changed by hand since, it counts from that change.
    clock += 2 * DAY;
    await store.put('workouts', { id: 'w', date: '2026-01-11' });
    expect((await backupStatus(db, clock + 7 * DAY - 1)).warn).toBe(false);
    // Going on with it, and a file from before the end, do what they did.
    clock += 1000;
    const text = await exportJson(db);
    await store.put('workouts', { id: 'w', ended_at: null });
    await importJson(db, text);
    expect(await store.openWorkout()).toMatchObject({ id: 'w' });
  });

  it('counts a workout that ended by itself from then, also after an earlier try to sync', async () => {
    await store.put('exercises', { id: 'e', name: 'e', kind: 'barbell' });
    await store.put('workouts', { id: 'w', date: '2026-01-10', started_at: clock });
    await store.logSet({ workoutId: 'w', exerciseId: 'e', machineId: null, weight: 100, unit: 'lb', reps: 5, seconds: null, suggestedReps: null });
    await sync(fakeOnline());
    clock = NOW + DAY;
    await store.put('gyms', { id: 'a', name: 'a' });
    await offline();
    clock = NOW + 5 * DAY;
    await closeStaleWorkouts(store, clock);
    await store.put('gyms', { id: 'a', name: 'b' });
    expect((await backupStatus(db, clock + 7 * DAY - 1)).warn).toBe(false);
    expect((await backupStatus(db, clock + 7 * DAY)).warn).toBe(true);
    await sync(fakeOnline());
    expect(await db.all("SELECT key FROM local WHERE key LIKE 'left_open%'")).toEqual([]);
  });

  it('counts from the first try to sync on a device that never completed one', async () => {
    const other = await emptyDb();
    clock = NOW - 100 * DAY;
    await newStore(other).put('gyms', { id: 'a', name: 'a' });
    clock = NOW;
    await importJson(db, await exportJson(other));
    expect((await backupStatus(db, NOW + 100 * DAY)).warn).toBe(false);
    await offline();
    clock += DAY;
    await offline();
    expect((await backupStatus(db, NOW + 7 * DAY - 1)).warn).toBe(false);
    expect((await backupStatus(db, NOW + 7 * DAY)).warn).toBe(true);
  });

  it('counts a change made after that first try from the change', async () => {
    await store.put('gyms', { id: 'a', name: 'a' });
    await offline();
    clock += DAY;
    await store.put('gyms', { id: 'a', name: 'b' });
    expect((await backupStatus(db, NOW + 8 * DAY - 1)).warn).toBe(false);
    expect((await backupStatus(db, NOW + 8 * DAY)).warn).toBe(true);
  });

  it('does not warn when nothing waits, however long ago the last sync was', async () => {
    await sync(fakeOnline());
    expect((await backupStatus(db, NOW + 100 * DAY)).warn).toBe(false);
  });

  it('does not warn about a new change after a long time away', async () => {
    await sync(fakeOnline());
    clock = NOW + 100 * DAY;
    await store.put('gyms', { id: 'a', name: 'a' });
    expect((await backupStatus(db, clock)).warn).toBe(false);
  });

  it('does not warn about one without a real time, also after it changed a few times', async () => {
    await sync(fakeOnline());
    clock = NOW + 100 * DAY;
    await newStore(db).put('machines', { id: 'm', exercise_id: 'press' });
    await db.run('UPDATE machines SET updated_at = 3');
    expect((await backupStatus(db, clock)).warn).toBe(false);
  });

  it('does not warn when a set after a long time away brings back or takes back what it uses', async () => {
    const logging = createStore(db, { now: () => clock, newId: () => `set-${clock}` });
    await store.put('exercises', { id: 'press', name: 'Press', kind: 'machine' });
    for (const id of ['A', 'B']) await store.put('gyms', { id, name: id });
    await store.hideAt('press', null, 'A');
    await sync(fakeOnline());
    clock = NOW + 100 * DAY;
    await store.put('workouts', { id: 'w', gym_id: 'A', date: '2026-04-20', started_at: clock });
    await logging.logSet({
      workoutId: 'w', exerciseId: 'press', machineId: null, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
    });
    expect((await backupStatus(db, clock)).warn).toBe(false);
    await store.moveWorkout('w', 'B');
    expect((await backupStatus(db, clock)).warn).toBe(false);
    await offline();
    expect((await backupStatus(db, clock + 7 * DAY)).warn).toBe(true);
  });

  it('does not warn about an old row within 7 days of the last sync', async () => {
    await sync(fakeOnline());
    clock = NOW - 100 * DAY;
    await store.put('gyms', { id: 'a', name: 'a' });
    expect((await backupStatus(db, NOW + 7 * DAY - 1)).warn).toBe(false);
    expect((await backupStatus(db, NOW + 7 * DAY)).warn).toBe(true);
  });

  it('does not take the library on a new phone for 56 years old', async () => {
    await store.seedLibrary();
    expect(await backupStatus(db, clock)).toMatchObject({ lastBackup: null, warn: false });
    await offline();
    expect((await backupStatus(db, clock)).warn).toBe(false);
  });

  it('still warns about imported rows without a date, 7 days after the first try to send them', async () => {
    await importFitnotes(db, {
      exercises: [], sets: [], bodyWeights: [{ id: 1, date: '2026-01-02', time: '07:15:00', value: 150.5, unit: 'lb' }],
    }, new Map(), 'UTC');
    await offline();
    clock += DAY;
    await offline();
    expect((await backupStatus(db, NOW + 7 * DAY - 1)).warn).toBe(false);
    expect((await backupStatus(db, NOW + 7 * DAY)).warn).toBe(true);
  });
});

describe('restoreCopy', () => {
  /** Answers copy 3 with the given pages, and a sync as the online store does. */
  function withCopy(online: Online, pages: Change[][]) {
    const asked: string[] = [];
    const fetcher = (async (url: string, init: RequestInit = {}) => {
      if (url.endsWith('/api/sync')) return online.fetch(url, init);
      asked.push(url);
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer made-up-key');
      const { pathname, searchParams } = new URL(url);
      if (pathname !== '/api/copies/3') return json({ error: 'not found' }, 404);
      const endOf = (page: Change[]) => `gyms/${page.at(-1)!.id}`;
      const after = searchParams.get('after');
      const index = after ? pages.findIndex((page) => endOf(page) === after) + 1 : 0;
      return json({ changes: pages[index], next: index < pages.length - 1 ? endOf(pages[index]) : null });
    }) as unknown as typeof fetch;
    return { asked, deps: deps(fetcher) };
  }

  it('brings back what was deleted or is missing, as new edits, and changes nothing else', async () => {
    await store.put('gyms', { id: 'edited', name: 'now' });
    await store.put('gyms', { id: 'gone & é', name: 'now' });
    await store.put('gyms', { id: 'since', name: 'since' });
    clock = NOW + 10;
    await store.remove('gyms', 'gone & é');
    const online = fakeOnline();
    await sync(online);
    clock = NOW + 500;
    const copy = withCopy(online, [
      [gym('edited', { name: 'then', updated_at: 5 }), gym('gone & é', { name: 'then', updated_at: 5 })],
      [gym('missing', { updated_at: 5 }), gym('was deleted', { deleted: 1, updated_at: 5 })],
    ]);
    expect(await restoreCopy(db, copy.deps, 3)).toBe(2);
    expect(copy.asked).toHaveLength(2);
    expect(await db.all('SELECT id, name, deleted, updated_at, dirty FROM gyms ORDER BY id')).toEqual([
      { id: 'edited', name: 'now', deleted: 0, updated_at: NOW, dirty: 0 },
      { id: 'gone & é', name: 'then', deleted: 0, updated_at: NOW + 500, dirty: 1 },
      { id: 'missing', name: 'missing', deleted: 0, updated_at: NOW + 500, dirty: 1 },
      { id: 'since', name: 'since', deleted: 0, updated_at: NOW, dirty: 0 },
    ]);
  });

  it('keeps a set logged while a damaged copy is read', async () => {
    const online = fakeOnline();
    await keepsSets(async (whileRead) => {
      const fetcher = (async (url: string, init: RequestInit) => (url.endsWith('/api/sync')
        ? online.fetch(url, init)
        : whileRead(JSON.stringify({ changes: [gym('x', { lat: 91 })], next: null })))) as unknown as typeof fetch;
      await expect(restoreCopy(db, deps(fetcher), 3)).rejects.toMatchObject({ reason: 'server' });
    });
  });

  it('brings back a row from before the tables changed', async () => {
    const copy = withCopy(fakeOnline(), [[gym('old', { updated_at: 5 })]]);
    await db.run('ALTER TABLE gyms ADD COLUMN floor INTEGER NOT NULL DEFAULT 2');
    expect(await restoreCopy(db, copy.deps, 3)).toBe(1);
    expect(await one('gyms', 'old')).toMatchObject({ floor: 2, deleted: 0 });
  });

  it('syncs first, so that a new phone does not undo later edits', async () => {
    const online = fakeOnline();
    online.accept([gym('a', { name: 'now' })]);
    const copy = withCopy(online, [[gym('a', { name: 'then', updated_at: 5 })]]);
    expect(await restoreCopy(db, copy.deps, 3)).toBe(0);
    expect(await one('gyms', 'a')).toMatchObject({ name: 'now', updated_at: NOW });
  });

  it.each<[string, (online: Online) => ReturnType<typeof withCopy>, number, string]>([
    ['there is no such copy', (online) => withCopy(online, [[gym('x')]]), 4, 'server'],
    ['a row is bad', (online) => withCopy(online, [[gym('x')], [gym('y', { lat: 91 })]]), 3, 'server'],
    ['the key is wrong', (online) => {
      online.before = () => json({}, 401);
      return withCopy(online, [[gym('x')]]);
    }, 3, 'key'],
  ])('changes nothing and tells why when %s', async (_, make, id, reason) => {
    await store.put('gyms', { id: 'a', name: 'a' });
    const copy = make(fakeOnline());
    await expect(restoreCopy(db, copy.deps, id)).rejects.toMatchObject({ reason });
    expect(await db.all('SELECT id FROM gyms')).toEqual([{ id: 'a' }]);
  });
});

it('sends help on a pull-up, a weight below 0, to another device', async () => {
  const online = fakeOnline();
  await store.put('workouts', { id: 'w1', date: '2026-01-10', started_at: NOW });
  await store.put('sets', { id: 's1', workout_id: 'w1', exercise_id: 'Pullups', position: 0, weight: -52.5, unit: 'lb', reps: 8 });
  await sync(online);
  const other = await emptyDb();
  await sync(online, other);
  expect(await one('sets', 's1', other)).toMatchObject({ weight: -52.5, dirty: 0 });
});

describe('a workout that another phone removed as empty', () => {
  const HOUR = 3_600_000;
  /** This phone logs with no signal, `minutes` after Start. The other one is opened later, and removes the workout, which is empty there. */
  async function removedElsewhere(afterHours: number, ...minutes: number[]): Promise<{ online: Online; otherDb: Db }> {
    const online = fakeOnline();
    await store.put('exercises', { id: 'e', name: 'e', kind: 'barbell' });
    await store.put('workouts', { id: 'w', date: '2026-01-10', started_at: NOW });
    await sync(online);
    const otherDb = await emptyDb();
    await sync(online, otherDb);
    for (const minute of minutes) {
      clock = NOW + minute * 60_000;
      await createStore(db, { now: () => clock, newId: () => `set-${minute}` }).logSet({
        workoutId: 'w', exerciseId: 'e', machineId: null, weight: 100, unit: 'lb', reps: 5, seconds: null, suggestedReps: null,
      });
    }
    clock = NOW + afterHours * HOUR;
    await closeStaleWorkouts(newStore(otherDb), clock);
    expect(await one('workouts', 'w', otherDb)).toMatchObject({ deleted: 1 });
    return { online, otherDb };
  }

  it.each([[[0, 1, 0]], [[1, 0, 1]]])('comes back with its sets, ended at the last one (synced in the order %j)', async (order) => {
    const { online, otherDb } = await removedElsewhere(5, 5, 10);
    clock += HOUR;
    for (const turn of order) expect(await sync(online, [db, otherDb][turn])).toEqual({ ok: true });
    expect(await everything(otherDb)).toEqual(await everything());
    expect(await one('workouts', 'w')).toMatchObject({ deleted: 0, ended_at: NOW + 10 * 60_000, dirty: 0 });
  });

  it('goes on when its last set was a moment ago', async () => {
    const { online, otherDb } = await removedElsewhere(2, 5, 119);
    await sync(online, otherDb);
    expect(await sync(online)).toEqual({ ok: true });
    expect(await store.openWorkout()).toMatchObject({ id: 'w' });
  });

  it('stays removed without a set', async () => {
    const { online, otherDb } = await removedElsewhere(2);
    await sync(online, otherDb);
    await sync(online);
    expect(await one('workouts', 'w')).toMatchObject({ deleted: 1 });
  });
});

describe('an exercise hidden on another phone between a set and a move to that gym', () => {
  it('keeps its set and history, and is on the list again after the next set there', async () => {
    const online = fakeOnline();
    await store.put('exercises', { id: 'press', name: 'Press', kind: 'machine' });
    for (const id of ['A', 'B']) await store.put('gyms', { id, name: id });
    await store.put('workouts', { id: 'w', gym_id: 'A', date: '2026-01-10', started_at: clock });
    await sync(online);
    const otherDb = await emptyDb();
    await sync(online, otherDb);
    let ids = 0;
    const phone = createStore(db, { now: () => clock, newId: () => `set-${++ids}` });
    const log = () => phone.logSet({
      workoutId: 'w', exerciseId: 'press', machineId: null, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
    });
    await log();
    clock += 1000;
    await newStore(otherDb).hideAt('press', null, 'B');
    clock += 1000;
    await phone.moveWorkout('w', 'B');
    for (const on of [otherDb, db, otherDb]) expect(await sync(online, on)).toEqual({ ok: true });
    expect(await everything(otherDb)).toEqual(await everything());

    // The hiding is later than the set, and nothing tells when the workout moved.
    expect(await phone.availableAt('B')).toEqual([]);
    const [machine] = await phone.machinesAt('press', 'B');
    expect(await phone.history({ exerciseId: 'press', machineId: machine.id }, 'lb')).toHaveLength(1);
    clock += 1000;
    await log();
    expect((await phone.availableAt('B')).map(({ id }) => id)).toEqual(['press']);
  });
});

describe('after the tables changed', () => {
  /** This phone has a newer app, whose gyms have three more columns. */
  const change1to2 = async (on: Db) => {
    await on.run("ALTER TABLE gyms ADD COLUMN colour TEXT NOT NULL DEFAULT 'it''s red'");
    await on.run('ALTER TABLE gyms ADD COLUMN floor INTEGER NOT NULL DEFAULT 2');
    await on.run('ALTER TABLE gyms ADD COLUMN phone TEXT');
  };

  it('takes in rows that an older app sent, with what the change gave the rows here', async () => {
    const online = fakeOnline();
    await store.put('gyms', { id: 'here', name: 'here' });
    await sync(online);
    online.accept([gym('elsewhere')]);
    await change1to2(db);
    expect(await sync(online)).toEqual({ ok: true });
    for (const id of ['here', 'elsewhere']) {
      expect(await one('gyms', id)).toMatchObject({ name: id, colour: "it's red", floor: 2, phone: null, dirty: 0 });
    }
    // Equal rows are not sent again only for that.
    expect(online.requests.at(-1)!.changes).toEqual([]);

    const anew = await emptyDb();
    await change1to2(anew);
    expect(await sync(online, anew)).toEqual({ ok: true });
    expect(await everything(anew)).toEqual(await everything());
  });

  it('refuses a row that lacks a column which has to be given', async () => {
    const online = fakeOnline();
    online.accept([change('gyms', { id: 'x', updated_at: NOW, deleted: 0, lat: null, lon: null })]);
    expect(await sync(online)).toEqual({ ok: false, reason: 'server' });
  });

  it('refuses a row with a column that is not known here, so that nothing of it is lost', async () => {
    const online = fakeOnline();
    online.accept([gym('x', { colour: 'red' })]);
    expect(await sync(online)).toEqual({ ok: false, reason: 'server' });
    expect(await one('gyms', 'x')).toBeUndefined();
  });
});

describe('what the app hears about a sync', () => {
  const tellingSync = async (online: Online): Promise<number> => {
    let told = 0;
    expect(await syncNow(db, { ...deps(online.fetch), onReceived: () => { told++; } })).toEqual({ ok: true });
    return told;
  };

  it('is told once when something changed here, and not about its own rows', async () => {
    const online = fakeOnline();
    await store.put('gyms', { id: 'a', name: 'a' });
    expect(await tellingSync(online)).toBe(0);
    online.accept(Array.from({ length: PAGE + 1 }, (_, i) => gym(`g${i}`)));
    expect(await tellingSync(online)).toBe(1);
    expect(await tellingSync(online)).toBe(0);
  });

  it('is told what came before a failure', async () => {
    const online = fakeOnline();
    online.accept(Array.from({ length: PAGE + 1 }, (_, i) => gym(`g${i}`)));
    online.before = ({ since }) => (since > 0 ? json({}, 500) : undefined);
    let told = 0;
    await syncNow(db, { ...deps(online.fetch), onReceived: () => { told++; } });
    expect(told).toBe(1);
  });

  it('stops at once when it is told to, and can go on later', async () => {
    await store.put('gyms', { id: 'a', name: 'a' });
    const stop = new AbortController();
    const silent = ((_: string, { signal }: RequestInit) => new Promise((_resolve, reject) => {
      signal!.addEventListener('abort', () => reject(new Error('aborted')));
      stop.abort();
    })) as unknown as typeof fetch;
    expect(await syncNow(db, { ...deps(silent), signal: stop.signal })).toEqual({ ok: false, reason: 'offline' });
    const online = fakeOnline();
    expect(await syncNow(db, { ...deps(online.fetch), signal: stop.signal })).toEqual({ ok: false, reason: 'offline' });
    expect(online.requests).toEqual([]);
    expect(await sync(online)).toEqual({ ok: true });
  });
});

describe('looking whether an online store is ready', () => {
  const asked: (string | null)[] = [];
  const answering = (answer: () => Response) => deps((async (_: string, init: RequestInit) => {
    expect(init.redirect).toBe('error');
    asked.push(new Headers(init.headers).get('authorization'));
    return answer();
  }) as unknown as typeof fetch);
  beforeEach(() => { asked.length = 0; });

  it.each<[string, () => Response, string | null]>([
    ['asks for a key', () => json({ error: 'key' }, 401), null],
    ['has no key yet', () => json({ error: 'not set up' }, 503), 'no key'],
    ['is something else that asks for a key', () => json({ error: 'login' }, 401), 'no store'],
    ['is a page that asks for a key', () => new Response('<html>', { status: 401 }), 'no store'],
    ['lets everyone in', () => json([]), 'no store'],
    ['is a page', () => new Response('<html>parked</html>', { status: 404 }), 'no store'],
    ['has a fault', () => json({ error: 'server' }, 500), 'server'],
    ['is not reached', () => { throw new TypeError('no signal'); }, 'offline'],
  ])('sends no key to one that %s', async (_, answer, missing) => {
    expect(await findStore(answering(answer))).toBe(missing);
    expect(asked).toEqual([null]);
  });

  it.each<[string, () => Response, string | null]>([
    ['is ready', () => json([]), null],
    ['has another key', () => json({ error: 'key' }, 401), 'key'],
    ['has no tables yet', () => json({ error: 'server' }, 500), 'server'],
    ['is something else', () => json({}), 'no store'],
    ['is a page', () => new Response('<html>'), 'no store'],
    ['is not reached', () => { throw new TypeError('no signal'); }, 'offline'],
  ])('tells with the key that it %s', async (_, answer, missing) => {
    expect(await checkKey(answering(answer))).toBe(missing);
    expect(asked).toEqual(['Bearer made-up-key']);
  });
});

describe('listCopies', () => {
  it('gives the copies, and says why it cannot', async () => {
    const copies = [{ id: 2, taken_at: NOW, rows: 5 }];
    expect(await listCopies(deps((async () => json(copies)) as unknown as typeof fetch))).toEqual(copies);
    for (const bad of [{}, [{ id: 'x' }], [null]]) {
      await expect(listCopies(deps((async () => json(bad)) as unknown as typeof fetch))).rejects.toMatchObject({ reason: 'server' });
    }
    await expect(listCopies(deps((async () => json({}, 401)) as unknown as typeof fetch))).rejects.toMatchObject({ reason: 'key' });
  });
});

describe('a change of the tables that changes values', () => {
  // What docs/building.md asks of such a list in MIGRATIONS.
  const change = (on: Db, to: string) => on.run("UPDATE gyms SET name = ?, dirty = 1, updated_at = updated_at + 1 WHERE id = 'g'", [to]);

  it.each([['a', 'b'], ['b', 'a']])('reaches the store and every phone, from %s to %s', async (from, to) => {
    const online = fakeOnline();
    const other = await emptyDb();
    await store.put('gyms', { id: 'g', name: from });
    for (const phone of [db, other]) expect(await syncNow(phone, deps(online.fetch))).toEqual({ ok: true });
    for (const phone of [db, other]) {
      await change(phone, to);
      expect(await syncNow(phone, deps(online.fetch))).toEqual({ ok: true });
    }
    const fresh = await emptyDb();
    for (const phone of [db, other, fresh]) {
      expect(await syncNow(phone, deps(online.fetch))).toEqual({ ok: true });
      expect(await phone.all('SELECT name, dirty FROM gyms')).toEqual([{ name: to, dirty: 0 }]);
    }
  });

  it('does not undo what was edited later on another phone', async () => {
    const online = fakeOnline();
    const other = await emptyDb();
    await store.put('gyms', { id: 'g', name: 'a' });
    for (const phone of [db, other]) await syncNow(phone, deps(online.fetch));
    clock += DAY;
    await newStore(other).put('gyms', { id: 'g', name: 'edited' });
    await change(db, 'b');
    for (const phone of [db, other, db]) await syncNow(phone, deps(online.fetch));
    expect(await db.all('SELECT name FROM gyms')).toEqual([{ name: 'edited' }]);
  });
});
