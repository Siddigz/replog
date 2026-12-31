// Walks through the online backup: real device databases against the real online store.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PAGE } from '../server/src/shared';
import type { CopyInfo } from '../server/src/shared';
import { KEY, startServer, URL_START } from '../server/test/server';
import type { Server } from '../server/test/server';
import type { Db } from './data/db';
import { importFitnotes, removeFitnotes } from './data/fitnotes';
import type { FitnotesData } from './data/fitnotes';
import { lastSetTimes, machineGroups } from './data/machines';
import { openNodeDb } from './data/nodeDb';
import { migrate, TABLES } from './data/schema';
import { createStore } from './data/store';
import type { Store } from './data/store';
import { backupStatus, restoreCopy, syncNow } from './data/sync';
import type { SyncResult } from './data/sync';
import { dataOf, exportJson } from './data/transfer';
import type { Row } from './data/transfer';
import { columnsOf } from './data/values';
import { closeStaleWorkouts, stillOpen } from './view/openWorkout';
import { changeExercise } from './view/ownExercise';
import { readDay } from './view/past';

const BENCH = 'Barbell_Bench_Press_-_Medium_Grip';
const PRESS = 'Leg_Press';
const NOW = Date.UTC(2026, 2, 2, 18);
const DAY = 86_400_000;

let server: Server;
beforeAll(async () => { server = await startServer(); });
afterAll(() => server.stop());

/** Makes the online store anew, which is quicker than starting another. */
async function newOnlineStore(): Promise<void> {
  // Not as a batch: on a busy computer its statements can be freed before it reaches the server.
  await server.db.exec([
    'DELETE FROM rows', 'DELETE FROM copies', 'DELETE FROM copy_rows',
    'UPDATE store SET id = lower(hex(randomblob(16))), last = 0, schema = 0',
  ].join('\n'));
}
beforeEach(newOnlineStore);

interface Device { name: string; db: Db; store: Store; clock: number; fetch: typeof fetch }

async function openDevice(name: string, path?: string): Promise<Device> {
  const db = openNodeDb(path);
  await migrate(db);
  const [{ count }] = await db.all<{ count: number }>('SELECT COUNT(*) AS count FROM sets');
  let ids = count;
  const device = { name, db, clock: NOW, fetch: server.fetch } as Device;
  device.store = createStore(db, { now: () => device.clock, newId: () => `${name}-${++ids}` });
  return device;
}

const depsOf = (device: Device) =>
  ({ fetch: device.fetch, url: URL_START, key: KEY, now: () => device.clock });
const sync = (device: Device): Promise<SyncResult> => syncNow(device.db, depsOf(device));

async function syncAll(...devices: Device[]): Promise<void> {
  for (const device of devices) expect(await sync(device)).toEqual({ ok: true });
}

const noSignal = (async () => { throw new TypeError('no signal'); }) as unknown as typeof fetch;
/** The online store gets the request, but its answer never arrives. */
const lostReply = (async (url: string, init: RequestInit) => {
  await server.fetch(url, init);
  throw new TypeError('no signal');
}) as unknown as typeof fetch;

/** Expects the same data on every device and, as a new one would get it, in the online store. */
async function expectEqual(...devices: Device[]): Promise<void> {
  const fresh = await openDevice('fresh');
  await syncAll(fresh);
  const expected = await exportJson(fresh.db);
  for (const { db, clock } of devices) {
    expect(await exportJson(db)).toBe(expected);
    expect(await backupStatus(db, clock)).toMatchObject({ waiting: 0, warn: false });
  }
}

const log = (on: Device, workoutId: string, weight: number, exerciseId = BENCH, machineId: string | null = null) =>
  on.store.logSet({
    workoutId, exerciseId, machineId, weight, unit: 'lb', reps: 10, seconds: null, suggestedReps: null,
  });

const weights = async ({ db }: Device): Promise<number[]> =>
  (await db.all<{ weight: number }>('SELECT weight FROM sets WHERE deleted = 0 ORDER BY weight')).map((s) => s.weight);

/** A phone that has been in use: the library, a gym and a workout with two sets. */
async function usedPhone(name = 'phone'): Promise<Device> {
  const phone = await openDevice(name);
  await phone.store.seedLibrary();
  await phone.store.put('gyms', { id: 'gym', name: 'Gym Été 💪', lat: 1.5, lon: -2.25 });
  await phone.store.put('workouts', { id: 'w', gym_id: 'gym', date: '2026-03-02', started_at: NOW });
  await log(phone, 'w', 100);
  await log(phone, 'w', 180, PRESS);
  return phone;
}

describe('a workout', () => {
  it('logged with no signal is sent once there is one', async () => {
    const phone = await usedPhone();
    await syncAll(phone);

    phone.fetch = noSignal;
    phone.clock += DAY;
    await phone.store.put('workouts', { id: 'w2', gym_id: 'gym', date: '2026-03-03', started_at: phone.clock });
    for (const weight of [101, 102, 103]) {
      await log(phone, 'w2', weight);
      expect(await sync(phone)).toEqual({ ok: false, reason: 'offline' });
    }
    await phone.store.put('workouts', { id: 'w2', ended_at: phone.clock });
    expect(await backupStatus(phone.db, phone.clock)).toEqual({ lastBackup: NOW, waiting: 4, warn: false });
    expect(await weights(phone)).toEqual([100, 101, 102, 103, 180]);

    phone.fetch = server.fetch;
    await syncAll(phone);
    expect(await backupStatus(phone.db, phone.clock)).toEqual({ lastBackup: phone.clock, waiting: 0, warn: false });
    const web = await openDevice('web');
    await syncAll(web);
    expect(await weights(web)).toEqual([100, 101, 102, 103, 180]);
    await expectEqual(phone, web);
  });

  it('goes on after the app was killed in the middle of it and of a sync', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'replog-'));
    try {
      const path = join(folder, 'phone.db');
      const before = await openDevice('phone', path);
      await before.store.seedLibrary();
      await before.store.put('workouts', { id: 'w', date: '2026-03-02', started_at: NOW });
      await log(before, 'w', 100);
      await syncAll(before);
      await log(before, 'w', 110);
      // The set reaches the online store, but the app is gone before it hears so.
      let arrived = (): void => {};
      const sent = new Promise<void>((resolve) => { arrived = resolve; });
      before.fetch = (async (url: string, init: RequestInit) => {
        await server.fetch(url, init);
        arrived();
        return new Promise(() => {});
      }) as unknown as typeof fetch;
      void sync(before);
      await sent;
      await log(before, 'w', 120);

      const after = await openDevice('phone', path);
      after.clock += 60_000;
      expect(await after.store.openWorkout()).toMatchObject({ id: 'w', last_set_at: NOW });
      expect(await weights(after)).toEqual([100, 110, 120]);
      expect((await backupStatus(after.db, after.clock)).waiting).toBe(2);
      await log(after, 'w', 130);
      await syncAll(after);
      expect(await weights(after)).toEqual([100, 110, 120, 130]);
      await expectEqual(after);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});

describe('a workout that goes on while another phone is opened', () => {
  const HOUR = 3_600_000;
  /** The other phone saw the workout at its first set, and is opened when that is long ago. */
  async function openedElsewhere(): Promise<{ phone: Device; other: Device }> {
    const [phone, other] = [await usedPhone(), await openDevice('other')];
    await syncAll(phone, other);
    for (let i = 0; i < 5; i++) {
      phone.clock += HOUR / 2;
      await log(phone, 'w', 101 + i);
    }
    other.clock = phone.clock;
    await closeStaleWorkouts(other.store, other.clock);
    expect(await other.store.openWorkout()).toBeNull();
    return { phone, other };
  }

  it.each([
    ['its sets are online', ['phone', 'other', 'phone', 'other']], ['its phone had no signal', ['other', 'phone', 'other']],
  ])('is not ended, when %s', async (_, order) => {
    const { phone, other } = await openedElsewhere();
    for (const name of order) await syncAll(name === 'phone' ? phone : other);
    for (const { store, clock } of [phone, other]) {
      expect(await stillOpen(store, 'w', clock)).toMatchObject({ id: 'w', last_set_at: phone.clock });
    }
    await log(phone, 'w', 110);
    await syncAll(phone, other);
    await expectEqual(phone, other);
  });

  it('is ended at its real last set when that too is long ago by then', async () => {
    const { phone, other } = await openedElsewhere();
    const last = phone.clock;
    await syncAll(other);
    phone.clock = other.clock += 5 * HOUR;
    await syncAll(phone, other);
    expect(await other.store.get('workouts', 'w')).toMatchObject({ ended_at: last });
    await expectEqual(phone, other);
  });

  it('keeps the end by hand when another phone ends it later by itself', async () => {
    const { phone, other } = await openedElsewhere();
    phone.clock -= 60_000;
    await phone.store.put('workouts', { id: 'w', ended_at: phone.clock });
    const byHand = phone.clock;
    phone.clock = other.clock;
    // The other one had no signal until now, and sends its own end last.
    await syncAll(phone, other, phone);
    for (const { store } of [phone, other]) expect(await store.get('workouts', 'w')).toMatchObject({ ended_at: byHand });
    await expectEqual(phone, other);
  });

  it('stays ended when that was done by hand', async () => {
    const [phone, other] = [await usedPhone(), await openDevice('other')];
    await syncAll(phone, other);
    phone.clock = other.clock = NOW + 60_000;
    await log(phone, 'w', 101);
    await other.store.put('workouts', { id: 'w', ended_at: other.clock - 1 });
    await syncAll(phone, other, phone);
    expect(await phone.store.get('workouts', 'w')).toMatchObject({ ended_at: NOW + 59_999 });
  });
});

describe('a new phone', () => {
  it.each([['before the app adds its library', false], ['after it', true]])('gets everything, %s', async (_, seeded) => {
    const old = await usedPhone();
    await old.store.put('exercises', { id: BENCH, rep_min: 5, note: 'Feet flat' });
    await old.store.remove('exercises', 'Dead_Hang');
    await old.store.put('settings', { id: 'goal', value: '3' });
    for (let i = 0; i < PAGE + 100; i++) {
      await old.store.put('body_weights', { date: '2026-03-02', measured_at: NOW + i, value: 80 + i / 10, unit: 'kg' });
    }
    await syncAll(old);

    const phone = await openDevice('new');
    if (seeded) await phone.store.seedLibrary();
    await syncAll(phone);
    expect(await exportJson(phone.db)).toBe(await exportJson(old.db));
    // Adding it later changes nothing either.
    await phone.store.seedLibrary();
    expect(await exportJson(phone.db)).toBe(await exportJson(old.db));

    // The unfinished workout goes on there.
    expect(await phone.store.openWorkout()).toMatchObject({ id: 'w' });
    await log(phone, 'w', 190, PRESS);
    await syncAll(phone, old);
    await expectEqual(old, phone);
    expect(await weights(old)).toEqual([100, 180, 190]);
  });
});

describe('two devices that change the same row with no signal', () => {
  const rename = (name: string) => (on: Device) => on.store.put('gyms', { id: 'gym', name });
  const remove = (on: Device) => on.store.remove('gyms', 'gym');
  const changes: [string, (on: Device) => Promise<unknown>, (on: Device) => Promise<unknown>][] = [
    ['two names', rename('Éa'), rename('Zb')],
    ['a name and a deletion', rename('Éa'), remove],
  ];
  const times: [string, number][] = [['the first is later', -1], ['in the same millisecond', 0], ['the second is later', 1]];
  // Who syncs, in order. "ab" is both at a time.
  const orders = [['a', 'b', 'a'], ['b', 'a', 'b'], ['ab', 'ab'], ['ab', 'a', 'b'], ['ab', 'b', 'a']];

  it.each(changes.flatMap(([what, one, two]) => times.map(([when, later]) => ({ what, when, one, two, later }))))(
    'end equal, whichever syncs first: $what, $when', async ({ one, two, later }) => {
      const ends = new Set<string>();
      for (const order of orders) {
        await newOnlineStore();
        const [a, b] = [await openDevice('a'), await openDevice('b')];
        await a.store.put('gyms', { id: 'gym', name: 'Gym' });
        await syncAll(a, b);

        a.clock = NOW + 1000;
        b.clock = a.clock + later;
        await one(a);
        await two(b);
        const written = await Promise.all([a, b].map(({ db }) => exportJson(db)));
        expect(written[0]).not.toBe(written[1]);
        for (const step of order) {
          const synced = await Promise.all([...step].map((name) => sync(name === 'a' ? a : b)));
          expect(synced).toEqual([...step].map(() => ({ ok: true })));
        }
        await expectEqual(a, b);
        const end = await exportJson(a.db);
        expect(written).toContain(end);
        if (later !== 0) expect(end).toBe(written[later < 0 ? 0 : 1]);
        ends.add(end);
      }
      expect(ends.size).toBe(1);
    });
});

describe('an exercise that was renamed', () => {
  const nameOn = async ({ store }: Device) => (await store.get<{ name: string }>('exercises', BENCH))!.name;
  const rename = (device: Device, name: string) => changeExercise(device.store, BENCH, { name });
  async function twoPhones(): Promise<[Device, Device]> {
    const [a, b] = [await openDevice('a'), await openDevice('b')];
    await a.store.seedLibrary();
    await b.store.seedLibrary();
    return [a, b];
  }

  it('has the name on a second phone and on a new one, with its old sets, until it is emptied', async () => {
    const [a, b] = await twoPhones();
    await a.store.put('workouts', { id: 'w', date: '2026-03-01', started_at: NOW - DAY, ended_at: NOW - DAY + 60_000 });
    await a.store.put('sets', { workout_id: 'w', exercise_id: BENCH, position: 0, weight: 100, unit: 'lb', reps: 8, logged_at: NOW - DAY });
    await syncAll(a, b);
    a.clock += 1000;
    await rename(a, 'Flat Bench');
    const c = await openDevice('c');
    await c.store.seedLibrary();
    await syncAll(a, b, c);
    for (const device of [b, c]) {
      expect(await nameOn(device)).toBe('Flat Bench');
      expect((await readDay(device.store, { date: '2026-03-01' }, NOW, 'UTC')).workouts[0].exercises)
        .toMatchObject([{ title: 'Flat Bench', sets: [{ weight: 100 }] }]);
    }
    b.clock += 2000;
    await rename(b, '');
    await syncAll(b, a);
    expect(await nameOn(a)).toBe('Barbell Bench Press');
  });

  it.each([['first', 0], ['last', 1]])('on both phones has the later name, when the earlier one syncs %s', async (_, place) => {
    const [a, b] = await twoPhones();
    a.clock += 1000;
    b.clock += 2000;
    await rename(a, 'Earlier');
    await rename(b, 'Later');
    const order = place === 0 ? [a, b] : [b, a];
    await syncAll(...order, ...order);
    expect([await nameOn(a), await nameOn(b)]).toEqual(['Later', 'Later']);
  });
});

describe('a weekly copy', () => {
  it('brings back what was deleted by accident, on every device, and undoes nothing else', async () => {
    const [phone, web] = [await usedPhone(), await openDevice('web')];
    await phone.store.put('settings', { id: 'goal', value: '3' });
    await syncAll(phone, web);
    await server.weekly(NOW);

    const sets = await phone.db.all<{ id: string }>('SELECT id FROM sets');
    phone.clock += DAY;
    await phone.store.remove('workouts', 'w');
    for (const { id } of sets) await phone.store.remove('sets', id);
    await phone.store.put('settings', { id: 'goal', value: '4' });
    await phone.store.put('gyms', { id: 'new', name: 'New gym' });
    await syncAll(phone, web);
    expect(await weights(web)).toEqual([]);
    await server.weekly(NOW + 7 * DAY);

    const copies = await server.get<CopyInfo[]>('/api/copies');
    expect(copies.map(({ taken_at }) => taken_at)).toEqual([NOW + 7 * DAY, NOW]);
    phone.clock += 7 * DAY;
    expect(await restoreCopy(phone.db, depsOf(phone), copies[1].id)).toBe(3);
    await syncAll(phone, web);
    await expectEqual(phone, web);
    expect(await weights(web)).toEqual([100, 180]);
    expect(await web.store.openWorkout()).toMatchObject({ id: 'w' });
    expect(await web.store.get('settings', 'goal')).toMatchObject({ value: '4' });
    expect(await web.store.get('gyms', 'new')).toMatchObject({ name: 'New gym' });
  });
});

describe('a FitNotes import', () => {
  const backup: FitnotesData = {
    exercises: [
      { id: 1, name: 'Flat Bench', measure: 'reps', sets: 2 },
      { id: 2, name: 'Seated Press', measure: 'reps', sets: 1 },
    ],
    sets: [
      { id: 1, exerciseId: 1, date: '2025-03-02', weightLb: 95, reps: 12, seconds: null },
      { id: 2, exerciseId: 1, date: '2025-03-02', weightLb: 115, reps: 9, seconds: null },
      { id: 3, exerciseId: 2, date: '2025-03-04', weightLb: 185, reps: 10, seconds: null },
    ],
    bodyWeights: [{ id: 1, date: '2025-03-02', time: '08:00:00', value: 80, unit: 'kg' }],
  };
  const choices = new Map([[1, BENCH], [2, PRESS]]);

  it('on one device reaches another, and importing it there too adds nothing', async () => {
    const [phone, web] = [await usedPhone(), await openDevice('web')];
    await web.store.seedLibrary();
    await syncAll(phone, web);
    expect(await importFitnotes(phone.db, backup, choices, 'UTC')).toMatchObject({ sets: 3 });
    await syncAll(phone, web);
    await expectEqual(phone, web);
    expect(await weights(web)).toEqual([95, 100, 115, 180, 185]);
    const [machine] = await web.store.machinesAt(PRESS, null);
    expect(machine.name).toBe('Leg Press');
    expect((await web.store.machineNames()).get(machine.id)).toMatchObject({ inFile: 'Seated Press' });
    expect(await web.store.history({ exerciseId: PRESS, machineId: machine.id }, 'lb')).toHaveLength(1);

    const before = await exportJson(web.db);
    expect(await importFitnotes(web.db, backup, choices, 'UTC')).toMatchObject({ sets: 0 });
    await syncAll(web, phone);
    expect(await exportJson(phone.db)).toBe(before);
    await expectEqual(phone, web);
  });
});

describe('an import from FitNotes that was taken back and done again', () => {
  const data: FitnotesData = {
    exercises: [{ id: 2, name: 'Seated Press', measure: 'reps', sets: 1 }],
    sets: [{ id: 3, exerciseId: 2, date: '2025-03-04', weightLb: 185, reps: 10, seconds: null }],
    bodyWeights: [{ id: 1, date: '2025-03-02', time: '08:00:00', value: 80, unit: 'kg' }],
  };
  const choices = new Map([[2, PRESS]]);

  it('does not change a workout that got a set in a later import', async () => {
    const [phone, web] = [await usedPhone(), await openDevice('web')];
    await importFitnotes(phone.db, data, choices, 'UTC');
    const [before] = await phone.db.all<Row>("SELECT * FROM workouts WHERE id LIKE 'fn-%'");
    await importFitnotes(phone.db, {
      ...data, exercises: [{ ...data.exercises[0], sets: 2 }], sets: [...data.sets, { ...data.sets[0], id: 4, reps: 9 }],
    }, choices, 'UTC');
    await syncAll(phone, web, phone);
    expect(await web.db.all("SELECT * FROM workouts WHERE id LIKE 'fn-%'")).toEqual([{ ...before, dirty: 0 }]);
  });

  // A deletion is always dated later than an imported row, which has no date. So one left behind would win over the second import.
  it('leaves no deletion behind that could win over the new rows', async () => {
    const [phone, web] = [await openDevice('phone'), await openDevice('web')];
    await phone.store.seedLibrary();
    await importFitnotes(phone.db, data, choices, 'UTC');
    await removeFitnotes(phone.db);
    for (const table of TABLES) expect(await phone.db.all(`SELECT id FROM "${table}" WHERE id LIKE '%fn-%'`)).toEqual([]);
    expect(await importFitnotes(phone.db, data, choices, 'UTC')).toMatchObject({ sets: 1 });
    await syncAll(phone, web);
    await expectEqual(phone, web);
    expect(await weights(web)).toEqual([185]);
  });

  it('keeps what was deleted by hand deleted, on a phone that imports the file anew', async () => {
    const [phone, anew] = [await openDevice('phone'), await openDevice('new')];
    for (const { store, db } of [phone, anew]) {
      await store.seedLibrary();
      await importFitnotes(db, data, choices, 'UTC');
    }
    await phone.store.remove('sets', 'fn-set-3');
    await syncAll(phone, anew);
    expect(await weights(anew)).toEqual([]);
  });
});

describe('three devices', () => {
  it('that all send over a page of rows at the same moment end equal', async () => {
    const devices = await Promise.all(['a', 'b', 'c'].map((name) => openDevice(name)));
    for (const { name, store } of devices) {
      for (let i = 0; i < PAGE + 50; i++) {
        // Every third row is one that the others change too.
        await store.put('gyms', { id: i % 3 ? `${name}${i}` : `shared${i}`, name: `${name} ${i}` });
      }
    }
    expect(await Promise.all(devices.map(sync))).toEqual(devices.map(() => ({ ok: true })));
    await syncAll(...devices);
    await expectEqual(...devices);
  });

  // For one run alone: SEED=17 npx vitest run src/sync.walks.test.ts -t random
  const seeds = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: 200 }, (_, i) => i + 1);

  it('end equal after random edits, deletions and syncs, with requests and replies lost', async () => {
    for (const seed of seeds) {
      try {
        await randomRun(seed);
      } catch (error) {
        throw new Error(`The random run with seed ${seed} failed: ${(error as Error).message}`, { cause: error });
      }
    }
  }, 300_000);
});

/** Numbers from 0 to 1 that are the same for the same seed (mulberry32). */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

async function randomRun(seed: number): Promise<void> {
  await newOnlineStore();
  const random = randomFrom(seed);
  const below = (count: number): number => Math.floor(random() * count);
  const pick = <T>(from: readonly T[]): T => from[below(from.length)];

  let time = NOW;
  const devices = await Promise.all(['a', 'b', 'c'].map((name) => openDevice(name)));
  // Their clocks differ by a little, or not at all.
  const ahead = devices.map(() => pick([0, 0, 1, 5]));
  const setClocks = (): void => devices.forEach((device, i) => { device.clock = time + ahead[i]; });
  setClocks();
  for (const { store } of devices) await store.put('exercises', { id: PRESS, name: 'Leg press', kind: 'machine' });

  /** The newest version ever seen of each row, wherever it was made. */
  const newest = new Map<string, { updated_at: number; data: string }>();
  async function remember(): Promise<void> {
    for (const { db } of devices) {
      for (const table of TABLES) {
        const columns = await columnsOf(db, table);
        for (const row of await db.all<Row>(`SELECT * FROM "${table}"`)) {
          const version = { updated_at: row.updated_at, data: dataOf(row, columns) };
          const old = newest.get(`${table} ${row.id}`);
          if (!old || version.updated_at > old.updated_at
            || (version.updated_at === old.updated_at && version.data > old.data)) {
            newest.set(`${table} ${row.id}`, version);
          }
        }
      }
    }
  }

  async function edit({ db, store }: Device): Promise<void> {
    const ids = async (table: string): Promise<string[]> =>
      (await db.all<{ id: string }>(`SELECT id FROM "${table}" WHERE deleted = 0 ORDER BY id`)).map(({ id }) => id);
    const [workouts, sets, machines] = [await ids('workouts'), await ids('sets'), await ids('machines')];
    const groups = await machineGroups(db);
    const usable = machines.filter((id) => !groups.get(id)!.end.deleted);
    const name = pick(['Red', 'Blue', 'Été', '\uff5e', '💪']);
    const what = below(10);
    if (what === 0) {
      await store.put('gyms', { id: pick(['g1', 'g2']), name });
    } else if (what === 1) {
      await store.put('machines', { id: pick(['m1', 'm2']), exercise_id: PRESS, name });
    } else if (what === 2 && usable.length > 1) {
      const [from, into] = [pick(usable), pick(usable)];
      if (from !== into) await store.mergeMachines(from, into);
    } else if (what === 3) {
      const table = pick(['gyms', 'machines', 'machines', 'workouts', 'sets', 'machine_gyms']);
      const live = await ids(table);
      if (live.length > 0) await store.remove(table, pick(live));
    } else if (what === 6 && workouts.length > 0) {
      await store.moveWorkout(pick(workouts), pick(['g1', 'g2']));
    } else if (what === 7) {
      await store.hideAt(PRESS, usable.length > 0 ? pick(usable) : null, pick(['g1', 'g2']));
    } else if (what === 4 && sets.length > 0) {
      await store.put('sets', { id: pick(sets), weight: below(5) });
    } else if (workouts.length === 0 || what === 5) {
      const id = pick(['w1', 'w2']);
      await store.put('workouts', { id, gym_id: pick(['g1', null]), date: '2026-03-02', started_at: NOW });
    } else {
      const machineId = usable.length > 0 && below(2) ? pick(usable) : null;
      await store.logSet({
        workoutId: pick(workouts), exerciseId: PRESS, machineId, weight: below(5), unit: 'lb', reps: 5, seconds: null,
        suggestedReps: null,
      });
    }
  }

  /**
   * Syncs some devices at the same time. Each waits before its request arrives and again before its reply does,
   * and the seed decides who goes on, so that a run can be repeated exactly.
   */
  async function syncTogether(together: Device[], safe: boolean): Promise<void> {
    const waiting = new Map<Device, () => void>();
    let unfinished = together.length;
    let moved = (): void => {};
    const turn = (device: Device): Promise<void> =>
      new Promise((resolve) => { waiting.set(device, resolve); moved(); });

    const syncs = together.map(async (device) => {
      try {
        const result = await syncNow(device.db, {
          ...depsOf(device),
          fetch: (async (url: string, init: RequestInit) => {
            const fate = safe ? 9 : below(10);
            await turn(device);
            if (fate === 0) throw new TypeError('the request is lost');
            const response = await server.fetch(url, init);
            const [text, { status }] = [await response.text(), response];
            await turn(device);
            if (!safe && below(3) === 0) await edit(device);
            if (fate === 1) throw new TypeError('the reply is lost');
            return new Response(fate === 2 ? text.slice(0, -5) : text, { status });
          }) as unknown as typeof fetch,
        });
        if (safe) expect(result).toEqual({ ok: true });
        else if (!result.ok) expect(['offline', 'server']).toContain(result.reason);
      } finally {
        unfinished--;
        moved();
      }
    });
    const all = Promise.all(syncs);
    all.catch(() => {});                         // seen below, once every device has stopped
    while (unfinished > 0) {
      while (waiting.size < unfinished) await new Promise<void>((resolve) => { moved = resolve; });
      if (unfinished === 0) break;
      const device = pick(together.filter((one) => waiting.has(one)));
      const go = waiting.get(device)!;
      waiting.delete(device);
      go();
    }
    await all;
  }

  for (let step = 0; step < 20; step++) {
    time += pick([0, 0, 1, 1000]);
    setClocks();
    const what = below(20);
    if (what === 0) await newOnlineStore();
    else if (what < 12) await edit(pick(devices));
    else if (what < 16) await syncTogether([pick(devices)], false);
    else await syncTogether(devices.filter(() => below(4) > 0), false);
    await remember();
  }

  // Once to send, once to receive, and once more for machines brought back by sets that arrived.
  for (let round = 0; round < 3; round++) {
    time += 1000;
    setClocks();
    await syncTogether(devices, true);
    await remember();
  }

  await expectEqual(...devices);
  const [{ db }] = devices;
  const kept = new Map<string, { updated_at: number; data: string }>();
  for (const table of TABLES) {
    const columns = await columnsOf(db, table);
    for (const row of await db.all<Row>(`SELECT * FROM "${table}"`)) {
      kept.set(`${table} ${row.id}`, { updated_at: row.updated_at, data: dataOf(row, columns) });
    }
  }
  const order = ([a]: [string, unknown], [b]: [string, unknown]): number => (a < b ? -1 : 1);
  expect([...kept].sort(order)).toEqual([...newest].sort(order));
  const lastSets = await lastSetTimes(db);
  const gone = await db.all<{ id: string; updated_at: number }>(
    `SELECT id, updated_at FROM machines WHERE deleted = 1
     UNION ALL SELECT id, updated_at FROM machine_gyms WHERE deleted = 1
     UNION ALL SELECT id, updated_at FROM exercise_gyms WHERE deleted = 1 OR available = 0`);
  expect(gone.filter(({ id, updated_at }) => (lastSets.get(id) ?? 0) > updated_at)).toEqual([]);
  expect(await db.all('SELECT s.id FROM sets s JOIN workouts w ON w.id = s.workout_id WHERE s.deleted = 0 AND w.deleted = 1')).toEqual([]);
}
