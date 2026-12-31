import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashOf, startServer } from '../../server/test/server';
import type { Server } from '../../server/test/server';
import type { Db } from '../data/db';
import { importFitnotes, readImported } from '../data/fitnotes';
import { openNodeDb } from '../data/nodeDb';
import { migrate } from '../data/schema';
import { createStore } from '../data/store';
import { exportCsv, exportJson, importJson } from '../data/transfer';
import { watchDb } from '../data/watchDb';
import { createChanges, tellWrites } from './live';
import { keepSending, readWidget } from './widget';
import type { WidgetSnapshot } from './widget';
import { createBackup, keyOf, readKey, reasonOf, storeAddress } from './backup';
import type { Backup } from './backup';
import { backupRow, broughtText, copyText, lastBackupText, missingText, newKeyText, notBroughtText, showBackup } from './backupText';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 2, 2, 18);
const OWN = keyOf('a1'.repeat(32));
const ADDRESS = 'https://replog.test';

let server: Server;
beforeAll(async () => { server = await startServer(hashOf(OWN)); });
afterAll(() => server.stop());

let clock: number;
let db: Db;
let backup: Backup;
let writes: string[];
let requests: string[];
let received: number;
let hear: () => void;
let timers: Map<number, () => void>;
let answer: typeof fetch;

/** Another phone, or this one after the app was closed. */
function openBackup(on: Db): Backup {
  let ids = 0;
  let keys = 0;
  return createBackup({
    db: watchDb(on, ({ call, sql }) => { if (call === 'run') writes.push(sql); }),
    fetch: ((url: string, init: RequestInit) => {
      requests.push(url);
      return answer(url, init);
    }) as unknown as typeof fetch,
    now: () => clock,
    timers: { set: (work) => { timers.set(++ids, work); return ids; }, clear: (id) => { timers.delete(id as number); } },
    makeKey: () => (keys++ === 0 ? OWN : keyOf(String(keys).repeat(64))),
    onReceived: () => { received++; hear(); },
  });
}
const newDb = async (): Promise<Db> => {
  const made = openNodeDb();
  await migrate(made);
  return made;
};
const putGym = (on: Db, id: string) => createStore(on, { now: () => clock, newId: () => 'x' }).put('gyms', { id, name: id });
const fire = () => { for (const [id, work] of [...timers]) { timers.delete(id); work(); } };
/** Until the backup has ended that runs or waits to run. */
const rest = async (of = backup) => {
  do await of.alone(async () => {}).catch(() => {}); while ((await of.read()).isRunning);
};
/** Lets one go through to its end, without ending it. */
const through = async (of = backup) => {
  for (let i = 0; i < 2000; i++) {
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    if (!(await of.read()).isRunning) return;
  }
  throw new Error('It does not end');
};

beforeEach(async () => {
  await server.db.exec([
    'DELETE FROM rows', 'DELETE FROM copies', 'DELETE FROM copy_rows',
    'UPDATE store SET id = lower(hex(randomblob(16))), last = 0, schema = 0',
  ].join('\n'));
  clock = NOW;
  writes = [];
  requests = [];
  received = 0;
  hear = () => {};
  timers = new Map();
  answer = server.fetch;
  db = await newDb();
  backup = openBackup(db);
});
afterEach(() => rest());

describe('before it is set up', () => {
  it('sends nothing and writes nothing, whatever happens', async () => {
    await backup.start();
    await putGym(db, 'a');
    backup.changed();
    backup.wake();
    backup.leave();
    expect(await backup.read()).toEqual({
      isOn: false, wasOn: false, isRunning: false, lastBackup: null, waiting: 1, warn: false, problem: null,
    });
    clock += 100 * DAY;
    expect((await backup.read()).warn).toBe(false);
    expect([requests, writes, timers.size]).toEqual([[], [], 0]);
  });

  it('leaves an import that can be taken back so, also after a check and with a key', async () => {
    await importFitnotes(db, {
      exercises: [], sets: [], bodyWeights: [{ id: 1, date: '2026-01-02', time: '07:15:00', value: 150.5, unit: 'lb' }],
    }, new Map(), 'UTC');
    expect(await backup.check(ADDRESS, await backup.key())).toBeNull();
    backup.changed();
    expect(await readImported(db)).toMatchObject({ isSent: false });

    // From the first try on it is not known what arrived.
    answer = (async () => { throw new TypeError('no signal'); }) as unknown as typeof fetch;
    await backup.turnOn(ADDRESS, OWN);
    await through();
    expect(await readImported(db)).toMatchObject({ isSent: true });
    await backup.turnOff();
    expect(await readImported(db)).toMatchObject({ isSent: true });
  });
});

describe('the key', () => {
  it('is made once, stays, and is in no export', async () => {
    const key = await backup.key();
    expect(key).toBe(OWN);
    expect(await backup.key()).toBe(key);
    expect(await openBackup(db).key()).toBe(key);
    await backup.turnOn(ADDRESS, key);
    await through();
    for (const text of [await exportJson(db), await exportCsv(db)]) {
      expect(text).not.toContain(key.slice(7));
      expect(text).not.toContain('replog.test');
    }
    expect(requests.join()).not.toContain(key.slice(7));
  });

  it('can be read while an import runs', async () => {
    await backup.key();
    let end = () => {};
    const importing = backup.alone(() => new Promise<void>((resolve) => { end = resolve; }));
    expect(await backup.key()).toBe(OWN);
    expect(await openBackup(db).key()).toBe(OWN);
    end();
    await importing;
  });

  it('is made only once when it is asked for twice at a time', async () => {
    expect(await Promise.all([backup.key(), backup.key()])).toEqual([OWN, OWN]);
  });

  it('can be replaced, and the store then has to be told', async () => {
    await backup.key();
    const other = await backup.replaceKey();
    expect(other).not.toBe(OWN);
    expect(await backup.key()).toBe(other);
    expect(await backup.check(ADDRESS, other)).toBe('key');
  });
});

describe('where the key goes', () => {
  let got: [address: string, key: string | null][];
  const servers: Record<string, (hasKey: boolean) => Response | null> = {};
  const say = (body: unknown, status: number) => new Response(JSON.stringify(body), { status });
  beforeEach(() => {
    got = [];
    // A null goes on to the real store.
    Object.assign(servers, {
      'https://parked.test': () => new Response('<html>parked</html>'),
      'https://liar.test': (hasKey: boolean) => (hasKey ? new Response('<html>thank you</html>') : say({ error: 'key' }, 401)),
      [ADDRESS]: () => null,
    });
    answer = (async (url: string, init: RequestInit) => {
      const { origin } = new URL(url);
      const key = new Headers(init.headers).get('authorization')?.slice(7) ?? null;
      got.push([origin, key]);
      return servers[origin](key !== null) ?? server.fetch(url.replace(origin, ADDRESS), init);
    }) as unknown as typeof fetch;
  });

  it('is only to a server that has shown to be a store', async () => {
    const key = await backup.key();
    expect(await backup.check('https://parked.test', key)).toBe('no store');
    expect(got).toEqual([['https://parked.test', null]]);
    expect(await backup.check(ADDRESS, key)).toBeNull();
    expect(got.slice(1)).toEqual([[ADDRESS, null], [ADDRESS, key]]);
  });

  it('is never to a second address, whether the key is of this phone or another one', async () => {
    const key = await backup.key();
    for (const use of [key, keyOf('c3'.repeat(32))]) {
      got = [];
      expect(await backup.check('https://liar.test', use)).toBe('no store');
      expect(got.at(-1)).toEqual(['https://liar.test', use]);
      got = [];
      expect(await backup.check(ADDRESS, use)).toBe('used key');
      expect(got).toEqual([[ADDRESS, null]]);
    }
    // Also after the app was closed. A new key can be used.
    const again = openBackup(db);
    expect(await again.check(ADDRESS, key)).toBe('used key');
    expect(await backup.check(ADDRESS, await backup.replaceKey())).toBe('key');
  });

  it('waits only a moment for an answer', async () => {
    answer = ((_: string, { signal }: RequestInit) => new Promise((_resolve, reject) => {
      signal!.addEventListener('abort', () => reject(new Error('aborted')));
    })) as unknown as typeof fetch;
    const checking = backup.check(ADDRESS, OWN);
    expect(timers.size).toBe(1);
    fire();
    expect(await checking).toBe('offline');
    answer = server.fetch;
    expect(await backup.check(ADDRESS, OWN)).toBeNull();
    expect(timers.size).toBe(0);
  });

  it('can be to the same address again and again', async () => {
    for (let i = 0; i < 2; i++) expect(await backup.check(ADDRESS, OWN)).toBeNull();
    await backup.turnOn(ADDRESS, OWN);
    await through();
    await backup.turnOff();
    expect(await backup.check('https://liar.test', OWN)).toBe('used key');
    expect(await backup.check(ADDRESS, OWN)).toBeNull();
  });
});

describe('once it is on', () => {
  const sent = async () => (await server.db.prepare('SELECT id FROM rows ORDER BY id').all<{ id: string }>()).results.map(({ id }) => id);

  it('sends everything at once, and later changes after a moment', async () => {
    await putGym(db, 'a');
    await backup.turnOn(ADDRESS, OWN);
    await through();
    expect(await sent()).toEqual(['a']);
    expect(await backup.read()).toMatchObject({ isOn: true, wasOn: true, lastBackup: NOW, waiting: 0, problem: null });
    expect(received).toBe(0);

    await putGym(db, 'b');
    backup.changed();
    expect(await sent()).toEqual(['a']);
    fire();
    await through();
    expect(await sent()).toEqual(['a', 'b']);
    expect(timers.size).toBe(0);
  });

  it('goes on after the app was closed, and tells what other phones changed', async () => {
    await backup.turnOn(ADDRESS, OWN);
    await through();
    const otherDb = await newDb();
    const other = openBackup(otherDb);
    await putGym(otherDb, 'theirs');
    await other.turnOn(ADDRESS, OWN);
    await through(other);
    const again = openBackup(db);
    await again.start();
    await through(again);
    expect(received).toBe(1);
    expect(await db.all('SELECT id FROM gyms')).toEqual([{ id: 'theirs' }]);
  });

  it('sends what waits when the app is left', async () => {
    await backup.turnOn(ADDRESS, OWN);
    await through();
    await putGym(db, 'a');
    backup.changed();
    backup.leave();
    await through();
    expect(await sent()).toEqual(['a']);
  });

  it('tells its state meanwhile, and why it did not work', async () => {
    const seen: number[] = [];
    backup.subscribe(() => seen.push(backup.turn()));
    answer = (async () => { throw new TypeError('no signal'); }) as unknown as typeof fetch;
    await putGym(db, 'a');
    await backup.turnOn(ADDRESS, OWN);
    await through();
    expect(await backup.read()).toMatchObject({ problem: 'offline', waiting: 1, warn: false });
    expect(new Set(seen).size).toBe(seen.length);
    clock += 7 * DAY;
    expect((await backup.read()).warn).toBe(true);
    answer = server.fetch;
    fire();
    await through();
    expect(await backup.read()).toMatchObject({ problem: null, waiting: 0, warn: false });
  });

  it('sends nothing more once it is off, says nothing, and can be turned on again', async () => {
    await backup.turnOn(ADDRESS, OWN);
    await through();
    await putGym(db, 'a');
    backup.changed();
    await backup.turnOff();
    requests = [];
    fire();
    backup.wake();
    await through();
    clock += 100 * DAY;
    expect(await backup.read()).toMatchObject({ isOn: false, wasOn: true, waiting: 1, warn: false });
    expect(requests).toEqual([]);
    const again = openBackup(db);
    await again.start();
    expect((await again.read()).isOn).toBe(false);
    await again.turnOn((await again.address())!, await again.key());
    await through(again);
    expect(await sent()).toEqual(['a']);
  });
});

describe('what is kept on the phone', () => {
  it('has the address as it was typed, until the backup is on', async () => {
    expect(await backup.address()).toBeNull();
    await backup.keepTyped('replog.some');
    expect(await openBackup(db).address()).toBe('replog.some');
    expect(await backup.read()).toMatchObject({ isOn: false, wasOn: false });
    await backup.turnOn(ADDRESS, OWN);
    expect(await backup.address()).toBe(ADDRESS);
  });

  it('is not said to be off when it cannot be read, and goes on once it can', async () => {
    await backup.turnOn(ADDRESS, OWN);
    await through();
    let isBroken = true;
    const again = openBackup({ ...db, all: async (sql, params) => {
      if (isBroken) throw new Error('disk');
      return db.all(sql, params);
    } });
    await expect(again.start()).rejects.toThrow('disk');
    await expect(again.read()).rejects.toThrow('disk');
    isBroken = false;
    await putGym(db, 'a');
    again.wake();
    await through(again);
    expect(await again.read()).toMatchObject({ isOn: true, waiting: 0 });
  });
});

describe('an import or a restore', () => {
  it('ends the backup that runs, runs alone, and the backup goes on after it', async () => {
    let isBusy = false;
    let overlaps = 0;
    let hasArrived = () => {};
    const arrived = new Promise<void>((resolve) => { hasArrived = resolve; });
    answer = ((_: string, { signal }: RequestInit) => new Promise((_resolve, reject) => {
      signal!.addEventListener('abort', () => reject(new Error('aborted')));
      hasArrived();
    })) as unknown as typeof fetch;
    await putGym(db, 'a');
    await backup.turnOn(ADDRESS, OWN);
    await arrived;
    answer = (async (url: string, init: RequestInit) => {
      if (isBusy) overlaps++;
      return server.fetch(url, init);
    }) as unknown as typeof fetch;

    const file = await exportJson(await (async () => {
      const from = await newDb();
      await putGym(from, 'from a file');
      return from;
    })());
    await backup.alone(async () => {
      isBusy = true;
      backup.wake();
      await importJson(db, file);
      await new Promise((resolve) => { setTimeout(resolve, 30); });
      isBusy = false;
    });
    // Ended on purpose, so nothing is wrong.
    expect((await backup.read()).problem).toBeNull();
    fire();
    await through();
    expect(overlaps).toBe(0);
    expect(await backup.read()).toMatchObject({ waiting: 0, problem: null });
  });

  it('that fails does not stop the ones after it', async () => {
    await expect(backup.alone(async () => { throw new Error('bad file'); })).rejects.toThrow('bad file');
    expect(await backup.alone(async () => 5)).toBe(5);
  });
});

describe('a weekly copy', () => {
  it('is listed and brought back, tells the screens, and is sent', async () => {
    await putGym(db, 'a');
    await backup.turnOn(ADDRESS, OWN);
    await through();
    await server.weekly(NOW);
    const [copy] = await backup.copies();
    expect(copy).toMatchObject({ taken_at: NOW });
    expect(await backup.bringBack(copy.id)).toBe(0);
    expect(received).toBe(0);

    clock += DAY;
    await createStore(db, { now: () => clock, newId: () => 'x' }).remove('gyms', 'a');
    expect(await backup.bringBack(copy.id)).toBe(1);
    expect(received).toBe(1);
    await through();
    expect(await db.all('SELECT id, deleted, dirty FROM gyms')).toEqual([{ id: 'a', deleted: 0, dirty: 0 }]);
  });

  it('says why it cannot be brought back', async () => {
    await backup.turnOn(ADDRESS, OWN);
    await through();
    answer = (async () => { throw new TypeError('no signal'); }) as unknown as typeof fetch;
    expect(reasonOf(await backup.bringBack(1).catch((error: unknown) => error))).toBe('offline');
    expect(reasonOf(await backup.copies().catch((error: unknown) => error))).toBe('offline');
    expect(reasonOf(new Error('disk full'))).toBe('server');
  });
});

describe('what the owner types', () => {
  it.each([
    ['https://replog.someone.workers.dev', 'https://replog.someone.workers.dev'],
    [' Replog.Someone.workers.dev/ \n', 'https://replog.someone.workers.dev'],
    ['HTTPS://replog.someone.workers.dev/api/copies', 'https://replog.someone.workers.dev'],
    ['http://replog.someone.workers.dev', null],
    ['ftp://replog.someone.workers.dev', null],
    ['https://name@replog.someone.workers.dev', null],
    ['replog', null], ['', null], ['two words.dev', null],
  ])('takes %j as the address %j', (text, address) => {
    expect(storeAddress(text, false)).toBe(address);
  });

  it('takes an address without https only in a test build', () => {
    expect(storeAddress('http://10.0.2.2:8787', true)).toBe('http://10.0.2.2:8787');
    expect(storeAddress('http://10.0.2.2:8787', false)).toBeNull();
  });

  it('knows a key from its fingerprint', () => {
    expect(readKey(` ${OWN.toUpperCase()}\n`)).toBe(OWN);
    expect(readKey(`${OWN.slice(0, 20)} ${OWN.slice(20)}`)).toBe(OWN);
    for (const bad of ['', hashOf(OWN), OWN.slice(1), `${OWN}0`]) expect(readKey(bad)).toBeNull();
  });
});

describe('what the owner reads', () => {
  const ago = (ms: number) => lastBackupText(NOW - ms, NOW, 'UTC');
  it('says when the last backup was', () => {
    expect(lastBackupText(null, NOW, 'UTC')).toBe('No backup yet');
    expect([ago(-5000), ago(0), ago(59_999), ago(60_000), ago(5 * 60_000), ago(3_600_000), ago(23.9 * 3_600_000)]).toEqual([
      'just now', 'just now', 'just now', '1 min ago', '5 min ago', '1 h ago', '23 h ago',
    ].map((text) => `Last backup: ${text}`));
    expect([ago(DAY), ago(3 * DAY)]).toEqual(['Last backup: yesterday', 'Last backup: 3 days ago']);
  });

  const state = { isOn: true, wasOn: true, isRunning: false, lastBackup: NOW, waiting: 0, warn: false, problem: null };
  it('says what waits and what is wrong', () => {
    expect(showBackup(state, NOW, 'UTC')).toEqual({ last: 'Last backup: just now', waiting: null, problem: null });
    expect(showBackup({ ...state, waiting: 1, isRunning: true }, NOW, 'UTC')).toMatchObject({ last: 'Backing up', waiting: '1 change waits, saved on this phone' });
    expect(showBackup({ ...state, waiting: 1200, problem: 'offline' }, NOW, 'UTC')).toMatchObject({
      waiting: '1,200 changes wait, saved on this phone', problem: 'No answer. It tries again by itself.',
    });
    expect(showBackup({ ...state, problem: 'old app' }, NOW, 'UTC').problem).toContain('Update this one');
    expect(showBackup({ ...state, problem: 'offline', isRunning: true }, NOW, 'UTC').problem).toBeNull();
  });

  it('says what to do about a fault only when it lasts', () => {
    expect(showBackup({ ...state, problem: 'server' }, NOW, 'UTC').problem).toContain('tries again by itself');
    expect(showBackup({ ...state, problem: 'server', warn: true }, NOW, 'UTC').problem).toContain('npm run backup');
    expect(backupRow({ ...state, problem: 'server', warn: true }, NOW, 'UTC').detail).toContain('see why');
  });

  it('keeps the row in Settings short', () => {
    expect(backupRow({ ...state, isOn: false, wasOn: false }, NOW, 'UTC')).toEqual({ value: 'Not set up yet' });
    expect(backupRow({ ...state, isOn: false }, NOW, 'UTC')).toEqual({ value: 'Off' });
    expect(backupRow({ ...state, problem: 'offline' }, NOW, 'UTC')).toEqual({ detail: 'Last backup: just now' });
    expect(backupRow({ ...state, problem: 'key' }, NOW, 'UTC')).toEqual({ detail: 'Last backup: just now. It stopped, see why.' });
  });

  it('says what is missing, also with a key of another phone', () => {
    expect(missingText('key', false)).toContain('fingerprint');
    expect(missingText('key', true)).not.toContain('fingerprint');
    expect(missingText('no store', true)).toContain('no online copy');
  });

  it('speaks of no address where only a new key is entered', () => {
    for (const missing of ['offline', 'no store', 'key', 'used key', 'server', 'no key'] as const) expect(newKeyText(missing)).not.toMatch(/this address|that address/i);
  });

  it('dates a copy, and says what it brought back', () => {
    expect(copyText(NOW - 7 * DAY, NOW, 'UTC')).toEqual({ day: 'Feb 23', ago: '7 days ago' });
    expect(copyText(NOW - 100 * DAY, NOW, 'UTC').day).toBe('Nov 22, 2025');
    expect([0, 1, 12].map(broughtText)).toEqual(['Nothing was missing', 'Brought back 1 thing', 'Brought back 12 things']);
    expect(notBroughtText('offline')).toBe('No answer from your online copy. Nothing was changed.');
    expect(notBroughtText('key')).not.toContain('fingerprint');
  });
});

describe('the widget on the home screen', () => {
  const WORKOUTS = 700;
  let sent: WidgetSnapshot[];
  let told: Db;
  let stop: () => void;

  /** Another phone with a set in each of many workouts, which is more than one page. */
  async function fillOther(): Promise<Db> {
    const other = await newDb();
    const store = createStore(other, { now: () => clock, newId: () => 'x' });
    await store.transaction(async (inside) => {
      for (let i = 0; i < WORKOUTS; i++) {
        const day = new Date(NOW - i * DAY);
        const at = day.getTime();
        await inside.put('workouts', { id: `w${i}`, date: day.toISOString().slice(0, 10), started_at: at, ended_at: at });
        await inside.put('sets', { id: `s${i}`, workout_id: `w${i}`, exercise_id: 'bench', position: 0, weight: 100, unit: 'lb', reps: 8, logged_at: at });
      }
    });
    return other;
  }

  beforeEach(() => {
    const changes = createChanges();
    hear = changes.notify;
    told = tellWrites(db, () => {
      changes.notify();
      backup.changed();
    });
    const store = createStore(told, { now: () => clock, newId: () => 'y' });
    sent = [];
    // In the background, where nothing puts several changes together.
    const sending = keepSending(changes, async () => { sent.push(await readWidget(store, clock, 'UTC')); }, false);
    stop = sending.stop;
  });
  afterEach(() => stop());

  it('is sent once for all that a backup brings, and not for one that only sends', async () => {
    const other = openBackup(await fillOther());
    const silent = hear;
    hear = () => {};
    await other.turnOn(ADDRESS, OWN);
    await through(other);
    hear = silent;
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].days).toEqual([]);

    await backup.turnOn(ADDRESS, OWN);
    await through();
    expect((await db.all('SELECT id FROM sets')).length).toBe(WORKOUTS);
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].days).toEqual(['2026-02-23', '2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);

    // Its own gym is one change here, and sending it is none.
    await putGym(told, 'a');
    backup.wake();
    await through();
    expect((await backup.read()).waiting).toBe(0);
    await expect.poll(() => sent.length).toBe(3);
  });

  it('is sent once for a file that is restored', async () => {
    const text = await exportJson(await fillOther());
    await expect.poll(() => sent.length).toBe(1);
    await backup.alone(() => importJson(told, text));
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].days).toHaveLength(8);
  });
});
