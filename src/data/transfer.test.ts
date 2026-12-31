import { beforeEach, describe, expect, it } from 'vitest';
import { HOME } from '../core/home';
import { setupFor } from '../core/setup';
import type { ExerciseSetup } from '../core/setup';
import library from '../library/exercises.json';
import type { Db, SqlValue } from './db';
import { importFitnotes } from './fitnotes';
import { openNodeDb } from './nodeDb';
import { migrate, TABLES } from './schema';
import { createStore } from './store';
import type { Store } from './store';
import { BadBackupError, exportCsv, exportJson, importJson, mergeRows, previewJson } from './transfer';
import type { Preview, Row } from './transfer';
import { watchDb } from './watchDb';
import type { Statement } from './watchDb';

let db: Db;
let store: Store;
let clock: number;
let ids: number;

const newStore = (on: Db): Store => createStore(on, { now: () => clock, newId: () => `id-${++ids}` });

async function emptyDb(): Promise<Db> {
  const made = openNodeDb();
  await migrate(made);
  return made;
}

beforeEach(async () => {
  clock = 1000;
  ids = 0;
  db = await emptyDb();
  store = newStore(db);
});

/** At least one row in every table. */
async function fill(into: Store): Promise<void> {
  await into.put('gyms', { id: 'gymA', name: 'Gym A', lat: 1.5, lon: -2.25 });
  await into.put('exercises', {
    id: 'press', name: 'Press', kind: 'machine', primary_muscles: '["chest"]', step: 2.5, step_unit: 'kg',
  });
  await into.put('machines', {
    id: 'm1', exercise_id: 'press', plates: 1, empty_weight: 17.5, empty_unit: 'kg',
  });
  await into.put('machine_gyms', { machine_id: 'm1', gym_id: 'gymA' });
  await into.put('exercise_gyms', { exercise_id: 'press', gym_id: 'gymA', available: 1 });
  await into.put('workouts', { id: 'w1', gym_id: 'gymA', date: '2026-03-01', started_at: 500 });
  await into.put('sets', {
    id: 's1', workout_id: 'w1', exercise_id: 'press', machine_id: 'm1', position: 0, weight: 100, unit: 'lb',
    reps: 10,
  });
  await into.put('visits', { id: 'v1', gym_id: 'gymA', arrived_at: 400 });
  await into.put('body_weights', { id: 'b1', date: '2026-03-01', value: 70.5, unit: 'kg' });
  await into.put('settings', { id: 'unit', value: '"lb"' });
}

/** Every column of every row, to show that nothing changed. */
async function everything(of: Db = db): Promise<Record<string, unknown[]>> {
  const found: Record<string, unknown[]> = {};
  for (const table of TABLES) found[table] = await of.all(`SELECT * FROM ${table} ORDER BY rowid`);
  return found;
}

const one = async (table: string, id: string, of: Db = db): Promise<Record<string, SqlValue> | undefined> =>
  (await of.all<Record<string, SqlValue>>(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0];

interface Backup { app: string; version: number; tables: Record<string, Row[]> }
const parse = (text: string): Backup => JSON.parse(text) as Backup;

/**
 * A backup that would change `db`: every row is newer than the one there, and the first table has a new
 * one. It is spoiled by `spoil`, so that a partial import would show.
 */
async function spoiled(spoil: (backup: Backup) => void): Promise<string> {
  await fill(store);
  const other = await emptyDb();
  clock = 2000;
  await fill(newStore(other));
  await newStore(other).put('gyms', { id: 'gymB', name: 'Gym B' });
  const backup = parse(await exportJson(other));
  spoil(backup);
  return JSON.stringify(backup);
}

async function refuses(text: string, message: RegExp = /damaged/): Promise<void> {
  const before = await everything();
  const failure = await importJson(db, text).then(() => null, (error: unknown) => error);
  expect(failure).toBeInstanceOf(BadBackupError);
  expect((failure as Error).message).toMatch(message);
  expect(await everything()).toEqual(before);
}

/** The database, noting every statement sent to it. */
function watched(on: Db) {
  const seen: Statement[] = [];
  return { db: watchDb(on, (statement) => { seen.push(statement); }), seen };
}

const NO_CHANGE: Preview = { added: {}, deleted: {}, updated: {}, stayDeleted: {} };

const gym = (id: string, more: Partial<Record<string, SqlValue>> = {}): Row =>
  ({ id, updated_at: 5000, deleted: 0, name: id, lat: null, lon: null, ...more }) as Row;

describe('exportJson', () => {
  it('writes every table with every column but dirty', async () => {
    await fill(store);
    const backup = parse(await exportJson(db));
    expect([backup.app, backup.version]).toEqual(['replog', 1]);
    expect(Object.keys(backup.tables).sort()).toEqual([...TABLES].sort());
    for (const table of TABLES) {
      const columns = await db.all<{ name: string }>('SELECT name FROM pragma_table_info(?)', [table]);
      expect(Object.keys(backup.tables[table][0]).sort())
        .toEqual(columns.map((c) => c.name).filter((name) => name !== 'dirty').sort());
    }
  });

  it('includes deleted rows', async () => {
    await fill(store);
    await store.remove('sets', 's1');
    expect(parse(await exportJson(db)).tables.sets).toMatchObject([{ id: 's1', deleted: 1 }]);
  });

  it('lists rows by id', async () => {
    for (const id of ['c', 'a', 'b']) await store.put('gyms', { id, name: id });
    expect(parse(await exportJson(db)).tables.gyms.map((row) => row.id)).toEqual(['a', 'b', 'c']);
  });

  it('reads everything in one transaction', async () => {
    const { db: watching, seen } = watched(db);
    await exportJson(watching);
    expect(seen.length).toBeGreaterThanOrEqual(TABLES.length);
    expect(seen.filter((statement) => !statement.inTransaction)).toEqual([]);
  });
});

describe('importJson', () => {
  it('takes a backup with another weight for a bar, which counts for an EZ bar only', async () => {
    await store.seedLibrary();
    const ids = ['Trap_Bar_Deadlift', 'EZ-Bar_Curl'];
    for (const id of ids) await store.put('exercises', { id, bar_weight: 35, bar_unit: 'lb' });
    const other = await emptyDb();
    await importJson(other, await exportJson(db));
    const rows = await Promise.all(ids.map((id) => newStore(other).get<ExerciseSetup>('exercises', id)));
    expect(rows.map((row) => row!.bar_weight)).toEqual([35, 35]);
    expect(rows.map((row) => setupFor(row!, null, 'lb').emptyWeight)).toEqual([45, 35]);
  });

  it('gives an identical export after importing into an empty database', async () => {
    await fill(store);
    await store.remove('visits', 'v1');
    const text = await exportJson(db);
    const other = await emptyDb();
    expect(await importJson(other, text)).toEqual({ added: TABLES.length, updated: 0 });
    expect(await exportJson(other)).toBe(text);
  });

  it('restores a database filled through every way of writing', async () => {
    await store.seedLibrary();
    await fill(store);
    await store.put('machines', { id: 'm2', exercise_id: 'press', name: 'Other press' });
    await store.put('workouts', { id: 'w2', gym_id: 'gymA', date: '2026-03-03', started_at: 900 });
    const logged = {
      workoutId: 'w2', weight: 62.5, unit: 'kg' as const, reps: 8, seconds: null, suggestedReps: 8,
    };
    await store.logSet({ ...logged, exerciseId: 'press', machineId: 'm2' });
    await store.logSet({ ...logged, exerciseId: 'Leg_Press', machineId: null });
    await store.logSet({ ...logged, exerciseId: 'Dead_Hang', machineId: null, reps: null, seconds: 45 });
    await store.mergeMachines('m2', 'm1');
    await importFitnotes(db, {
      exercises: [{ id: 1, name: 'Made-up Press', measure: 'reps', sets: 1 }],
      sets: [{ id: 1, exerciseId: 1, date: '2026-03-02', weightLb: 22.5, reps: 10, seconds: null }],
      bodyWeights: [{ id: 1, date: '2026-03-02', time: '07:15:00', value: 150.5, unit: 'lb' }],
    }, new Map([[1, 'new']]), 'UTC');

    const text = await exportJson(db);
    const other = await emptyDb();
    await importJson(other, text);
    expect(await exportJson(other)).toBe(text);
  });

  /** What a phone holds after a while, with everything the owner can enter. */
  async function used(): Promise<void> {
    await store.seedLibrary();
    await fill(store);
    await store.put('gyms', { id: 'home', name: 'Home' });
    await store.put('gyms', { id: 'gymB', name: 'Gym B', lat: 10.512345678, lon: 20.512345678 });
    await store.addAt('Pushups', 'home');
    await store.hideAt('Barbell_Squat', null, 'gymB');
    await store.put('machines', { id: 'm3', exercise_id: 'Leg_Press', name: 'Sled', plates: 1, empty_weight: 75, empty_unit: 'lb', note: 'seat 4\n“low”' });
    await store.put('settings', { id: 'includes-empty|s1', value: '125.5' });
    await store.put('settings', { id: 'unit', value: '"kg"' });
    await store.put('settings', { id: 'fixedMinute', value: 'null' });
    await store.put('visits', { id: 'v2', gym_id: 'gymB', arrived_at: 700 });
    await store.remove('gyms', 'gymA');
    await importFitnotes(db, {
      exercises: [{ id: 1, name: 'Made-up Press', measure: 'reps', sets: 1 }],
      sets: [{ id: 1, exerciseId: 1, date: '2026-03-02', weightLb: 22.5, reps: 10, seconds: null }],
      bodyWeights: [{ id: 1, date: '2026-03-02', time: '07:15:00', value: 150.5, unit: 'lb' }],
    }, new Map([[1, 'Leg_Press']]), 'UTC', { home: new Set([1]) });
  }

  /** Every column of every row by its id. */
  const contents = async (of: Db): Promise<Record<string, unknown[]>> => Object.fromEntries(
    await Promise.all(TABLES.map(async (table) => [table, await of.all(`SELECT * FROM "${table}" ORDER BY id`)] as const)));

  it('an export restored into an empty app is equal', async () => {
    await used();
    const before = await contents(db);
    for (const table of TABLES) expect(before[table].length, table).toBeGreaterThan(0);

    // As the app is after it was installed.
    const other = await emptyDb();
    await newStore(other).seedLibrary();
    await importJson(other, await exportJson(db));
    expect(await contents(other)).toEqual(before);
  });

  it('shows what a file adds and changes, and changes nothing yet', async () => {
    await used();
    const text = await exportJson(db);
    const other = await emptyDb();
    await newStore(other).seedLibrary();
    const before = await contents(other);
    const preview = await previewJson(other, text);
    expect(preview).toMatchObject({ added: { workouts: 2, sets: 2, body_weights: 2, gyms: 1, machines: 3 }, deleted: {}, stayDeleted: {} });
    expect(await contents(other)).toEqual(before);

    await importJson(other, text);
    expect(await previewJson(other, text)).toEqual(NO_CHANGE);
  });

  it('counts Home with the lists, as it is no gym', async () => {
    await fill(store);
    const gyms = (await previewJson(await emptyDb(), await exportJson(db))).added.gyms;
    await store.put('gyms', HOME);
    const { added } = await previewJson(await emptyDb(), await exportJson(db));
    expect(added.gyms).toBe(gyms);
    const only = await emptyDb();
    await newStore(only).put('gyms', HOME);
    expect(await previewJson(await emptyDb(), await exportJson(only))).toEqual({ ...NO_CHANGE, added: { exercise_gyms: 1 } });
  });

  describe('a file and what was deleted', () => {
    const others = async (): Promise<{ other: Db; there: Store }> => {
      await fill(store);
      await store.put('sets', { id: 's2', workout_id: 'w1', exercise_id: 'press', position: 1, weight: 90, unit: 'lb', reps: 8 });
      const other = await emptyDb();
      await importJson(other, await exportJson(db));
      clock = 2000;
      return { other, there: newStore(other) };
    };

    it('counts what was deleted here later, and leaves it deleted', async () => {
      const { other } = await others();
      const text = await exportJson(other);
      await store.remove('sets', 's1');
      await store.remove('sets', 's2');
      expect(await previewJson(db, text)).toEqual({ ...NO_CHANGE, stayDeleted: { sets: 2 } });
      await importJson(db, text);
      expect(await one('sets', 's1')).toMatchObject({ deleted: 1 });
    });

    it('names what it would delete here, and nothing that is not here', async () => {
      const { other, there } = await others();
      await there.remove('sets', 's1');
      await there.put('body_weights', { id: 'b9', date: '2026-03-01', value: 70, unit: 'kg' });
      await there.remove('body_weights', 'b9');
      expect(await previewJson(db, await exportJson(other))).toEqual({ ...NO_CHANGE, deleted: { sets: 1 } });
    });

    it('counts what it adds, and not what is left of it', async () => {
      const { other, there } = await others();
      await there.remove('sets', 's1');
      await there.remove('sets', 's2');
      await there.put('sets', { id: 's3', workout_id: 'w1', exercise_id: 'press', position: 2, weight: 80, unit: 'lb', reps: 8 });
      await there.put('gyms', { id: 'gymA', name: 'Renamed' });
      expect(await previewJson(db, await exportJson(other))).toEqual({ added: { sets: 1 }, deleted: { sets: 2 }, updated: { gyms: 1 }, stayDeleted: {} });
    });

    it('adds what was deleted here and brought back there', async () => {
      const { other, there } = await others();
      await store.remove('sets', 's1');
      clock = 3000;
      await there.put('sets', { id: 's1' });
      expect(await previewJson(db, await exportJson(other))).toEqual({ ...NO_CHANGE, added: { sets: 1 } });
    });

    it('counts a change that has the same time', async () => {
      const { other } = await others();
      await db.run("UPDATE gyms SET name = 'Aaa'");
      expect(await previewJson(db, await exportJson(other))).toEqual({ ...NO_CHANGE, updated: { gyms: 1 } });
    });
  });

  it('says in plain words that a file is damaged', async () => {
    const text = await spoiled((backup) => { backup.tables.gyms[0].name = 5 as never; });
    await expect(importJson(db, text)).rejects.toThrow(/^This backup is damaged\.$/);
  });

  it('refuses a damaged file before showing anything', async () => {
    await expect(previewJson(db, '{"app":"replog","version":1,"tables":{}}')).rejects.toThrow(BadBackupError);
  });

  it('accepts a file that starts with a byte-order mark', async () => {
    await fill(store);
    const other = await emptyDb();
    expect(await importJson(other, `\uFEFF${await exportJson(db)}`)).toEqual({ added: TABLES.length, updated: 0 });
  });

  it('drops only one byte-order mark', async () => {
    await refuses(await spoiled(() => {}).then((text) => `\uFEFF\uFEFF${text}`), /does not know this file/);
  });

  it('does not undo a newer edit with an older file', async () => {
    await fill(store);
    const old = await exportJson(db);
    clock = 2000;
    await store.put('gyms', { id: 'gymA', name: 'Renamed' });
    const before = await everything();
    expect(await importJson(db, old)).toEqual({ added: 0, updated: 0 });
    expect(await everything()).toEqual(before);
  });

  it('replaces a row with a newer one, keeping its time and marking it unsaved', async () => {
    await fill(store);
    const other = await emptyDb();
    await importJson(other, await exportJson(db));
    clock = 2000;
    await newStore(other).put('gyms', { id: 'gymA', name: 'Renamed' });
    await db.run('UPDATE gyms SET dirty = 0');

    expect(await importJson(db, await exportJson(other))).toEqual({ added: 0, updated: 1 });
    expect(await one('gyms', 'gymA')).toMatchObject({ name: 'Renamed', updated_at: 2000, dirty: 1 });
  });

  it('marks an added row unsaved and keeps its time', async () => {
    await fill(store);
    const other = await emptyDb();
    clock = 9000;
    await importJson(other, await exportJson(db));
    expect(await one('gyms', 'gymA', other)).toMatchObject({ updated_at: 1000, dirty: 1 });
  });

  it('takes the greater of two versions that are as new, and leaves the other alone', async () => {
    await fill(store);
    await store.put('gyms', { id: 'gymB', name: 'Gym B' });
    const backup = parse(await exportJson(db));
    backup.tables.gyms[0].name = 'Other';
    backup.tables.gyms[1].name = 'A gym';
    await db.run('UPDATE gyms SET dirty = 0');
    expect(await importJson(db, JSON.stringify(backup))).toEqual({ added: 0, updated: 1 });
    expect(await one('gyms', 'gymA')).toMatchObject({ name: 'Other', dirty: 1 });
    expect(await one('gyms', 'gymB')).toMatchObject({ name: 'Gym B', dirty: 0 });
  });

  it('changes nothing for equal rows, not even whether they are sent', async () => {
    await fill(store);
    await db.run('UPDATE gyms SET dirty = 0');
    const before = await everything();
    expect(await importJson(db, await exportJson(db))).toEqual({ added: 0, updated: 0 });
    expect(await everything()).toEqual(before);
  });

  it('orders non-ASCII text as the online store does', async () => {
    // Escaped, é starts with a backslash, which comes before z.
    await store.put('gyms', { id: 'a', name: 'é' });
    expect(await mergeRows(db, 'gyms', [gym('a', { updated_at: 1000, name: 'z' })])).toEqual({ added: 0, updated: 1 });
  });

  it('keeps a deleted set deleted after importing an older file that still has it', async () => {
    await fill(store);
    const old = await exportJson(db);
    clock = 2000;
    await store.remove('sets', 's1');
    await importJson(db, old);
    expect(await one('sets', 's1')).toMatchObject({ deleted: 1 });
  });

  it('brings back an edit of a library exercise on a newly seeded database', async () => {
    await store.seedLibrary();
    await store.put('exercises', { id: 'Leg_Press', name: 'My press', rest_seconds: 180 });
    const text = await exportJson(db);
    const fresh = await emptyDb();
    clock = 9000;
    await newStore(fresh).seedLibrary();
    expect(await importJson(fresh, text)).toEqual({ added: 0, updated: 1 });
    expect(await one('exercises', 'Leg_Press', fresh)).toMatchObject({ name: 'My press', rest_seconds: 180 });
  });

  it.each([['is kept over the older one of the file', false], ['gives way to what the owner changed', true]])('a corrected library exercise %s', async (_, isChanged) => {
    await store.seedLibrary();
    if (isChanged) await store.put('exercises', { id: 'Leg_Press', note: 'seat 4' });
    const text = await exportJson(db);
    const other = await emptyDb();
    await newStore(other).seedLibrary(library.map((one) => (one.id === 'Leg_Press' ? { ...one, name: 'Corrected', revised: 1 } : one)));
    expect(await previewJson(other, text)).toEqual({ ...NO_CHANGE, updated: isChanged ? { exercises: 1 } : {} });
    await importJson(other, text);
    expect(await one('exercises', 'Leg_Press', other)).toMatchObject(isChanged ? { name: 'Leg Press', note: 'seat 4' } : { name: 'Corrected', updated_at: 1 });
    // The other way round, the older app takes the correction.
    if (isChanged) return;
    await importJson(db, await exportJson(other));
    expect(await one('exercises', 'Leg_Press')).toMatchObject({ name: 'Corrected', updated_at: 1 });
  });

  it('keeps a library exercise deleted on a newly seeded database', async () => {
    await store.seedLibrary();
    await store.remove('exercises', 'Leg_Press');
    const text = await exportJson(db);
    const fresh = await emptyDb();
    clock = 9000;
    await newStore(fresh).seedLibrary();
    await importJson(fresh, text);
    expect(await one('exercises', 'Leg_Press', fresh)).toMatchObject({ deleted: 1 });
  });

  it('refuses text that is not JSON', async () => {
    await fill(store);
    await refuses('not a backup {', /does not know this file/);
  });

  it.each(['{}', 'null', '[]', '"replog"'])('refuses %s', async (text) => {
    await fill(store);
    await refuses(text, /does not know this file/);
  });

  it('refuses the file of another app', async () => {
    await refuses(await spoiled((b) => { b.app = 'other'; }), /does not know this file/);
  });

  it('asks for an app update for a higher version', async () => {
    await refuses(await spoiled((b) => { b.version = 2; }), /newer.*[Uu]pdate/);
  });

  it.each([0, -1, 0.5, 1.5, '1', null, undefined])('refuses the version %s', async (version) => {
    await refuses(await spoiled((b) => { b.version = version as number; }));
  });

  it('refuses a row without an id in the last table', async () => {
    const last = TABLES[TABLES.length - 1];
    await refuses(await spoiled((b) => {
      delete (b.tables[last][0] as Partial<Row>).id;
    }));
  });

  it('refuses a file with no tables', async () => {
    await refuses(await spoiled((b) => { delete (b as Partial<Backup>).tables; }));
  });

  it('refuses a file with a table missing', async () => {
    await refuses(await spoiled((b) => { delete b.tables.visits; }));
  });

  it('refuses a file with an unknown table', async () => {
    await refuses(await spoiled((b) => { b.tables.photos = []; }));
  });

  it('refuses a file with a table under another name', async () => {
    await refuses(await spoiled((b) => {
      b.tables.photos = b.tables.visits;
      delete b.tables.visits;
    }));
  });

  it('refuses a table that is not a list', async () => {
    await refuses(await spoiled((b) => { b.tables.visits = {} as Row[]; }));
  });

  it.each([null, 3, 'row', []])('refuses the row %j', async (row) => {
    await refuses(await spoiled((b) => { b.tables.visits.push(row as unknown as Row); }));
  });

  it('refuses a column that is not in the schema, without putting it into SQL', async () => {
    const column = 'name" = 1, "x';
    const text = await spoiled((b) => { b.tables.gyms[0][column] = 'x'; });
    const { db: watching, seen } = watched(db);
    await expect(importJson(watching, text)).rejects.toThrow(BadBackupError);
    expect(seen.filter((statement) => statement.sql.includes(column))).toEqual([]);
    await refuses(text);
  });

  it.each([null, 'm1.jpg'])('takes a backup that still has the photo of a machine, without it: %j', async (photo) => {
    await fill(store);
    const text = await exportJson(db);
    const backup = parse(text);
    expect(backup.tables.machines[0]).not.toHaveProperty('photo');
    backup.tables.machines[0].photo = photo;
    const other = await emptyDb();
    await importJson(other, JSON.stringify(backup));
    expect(await exportJson(other)).toBe(text);
  });

  it('refuses a photo in place of another column, or in another table', async () => {
    await refuses(await spoiled((b) => {
      delete b.tables.machines[0].note;
      b.tables.machines[0].photo = 'm1.jpg';
    }));
    await refuses(await spoiled((b) => { b.tables.gyms[0].photo = 'm1.jpg'; }));
  });

  it('refuses a dirty column', async () => {
    await refuses(await spoiled((b) => { b.tables.gyms[0].dirty = 1; }));
  });

  it('refuses a row with a column missing', async () => {
    await refuses(await spoiled((b) => { delete b.tables.gyms[0].lat; }));
  });

  it('refuses a row with a column under another name', async () => {
    await refuses(await spoiled((b) => {
      b.tables.gyms[0].latitude = b.tables.gyms[0].lat;
      delete b.tables.gyms[0].lat;
    }));
  });

  it.each<[string, string, unknown]>([
    ['gyms', 'name', 5],
    ['gyms', 'name', true],
    ['gyms', 'name', null],
    ['gyms', 'name', { first: 'a' }],
    ['gyms', 'lat', 'north'],
    ['gyms', 'updated_at', 1.5],
    ['gyms', 'updated_at', '2000'],
    ['gyms', 'updated_at', null],
    ['sets', 'position', 0.5],
    ['gyms', 'deleted', 2],
    ['exercises', 'everywhere', -1],
    ['exercises', 'custom', 2],
    ['exercise_gyms', 'available', 2],
    ['exercises', 'kind', 'rope'],
    ['exercises', 'measure', 'distance'],
    ['exercises', 'step_unit', 'stone'],
    ['sets', 'unit', 'stone'],
    ['body_weights', 'unit', ''],
    ['workouts', 'date', '2026-02-30'],
    ['workouts', 'date', 'today'],
    ['workouts', 'focus', 'cardio'],
    ['body_weights', 'date', '2026-3-1'],
    ['exercises', 'primary_muscles', 'chest'],
    ['exercises', 'primary_muscles', '"chest"'],
    ['exercises', 'primary_muscles', '["wings"]'],
    ['exercises', 'secondary_muscles', '[["chest"]]'],
    ['settings', 'value', 'lb'],
    ['sets', 'weight', -1],
    ['sets', 'reps', -1],
    ['sets', 'position', -1],
    ['sets', 'suggested_reps', -1],
    ['sets', 'logged_at', -1],
    ['workouts', 'started_at', -1],
    ['workouts', 'ended_at', -1],
    ['visits', 'arrived_at', -1],
    ['body_weights', 'measured_at', -1],
    ['body_weights', 'value', 0],
    ['gyms', 'updated_at', -1],
    ['exercises', 'common', -1],
    ['exercises', 'rest_seconds', -1],
    ['exercises', 'step', 0],
    ['exercises', 'bar_weight', 0],
    ['exercises', 'bar_unit', 'stone'],
    ['exercises', 'rep_min', 0],
    ['exercises', 'rep_min', 13],
    ['exercises', 'rep_max', 0],
    ['exercises', 'rep_max', 7],
    ['exercises', 'plates', null],
    ['exercises', 'plates', 2],
    ['machines', 'plates', 2],
    ['machines', 'empty_weight', -1],
    ['machines', 'empty_unit', 'stone'],
    ['machines', 'step', 0],
    ['machines', 'step_unit', 'stone'],
    ['gyms', 'lat', 90.5],
    ['gyms', 'lat', -90.5],
    ['gyms', 'lon', 180.5],
    ['gyms', 'lon', -180.5],
    ['gyms', 'id', ''],
    ['gyms', 'id', null],
    ['gyms', 'id', 7],
    ['gyms', 'id', 'a\ud800b'],
    ['machines', 'note', 'a\udcaab'],
  ])('refuses %s.%s of %j', async (table, column, value) => {
    await refuses(await spoiled((b) => { b.tables[table][0][column] = value as SqlValue; }));
  });

  it('refuses text over 2,000 characters', async () => {
    await refuses(await spoiled((b) => { b.tables.gyms[0].name = 'x'.repeat(2001); }));
    await refuses(await spoiled((b) => { b.tables.settings[0].value = `"${'x'.repeat(1999)}"`; }));
  });

  it('refuses a hold of less than 0 seconds', async () => {
    await refuses(await spoiled((b) => { Object.assign(b.tables.sets[0], { reps: null, seconds: -1 }); }));
  });

  it('refuses a number too large to be finite', async () => {
    const text = await spoiled((b) => { b.tables.gyms[0].lat = 12345; });
    await refuses(text.replace('12345', '1e999'));
  });

  it('focus survives export and import', async () => {
    await fill(store);
    await store.put('workouts', { id: 'w1', focus: 'upper' });
    const other = await emptyDb();
    await importJson(other, await exportJson(db));
    expect(await one('workouts', 'w1', other)).toMatchObject({ focus: 'upper' });
  });

  it('accepts null where the schema and the settings allow it', async () => {
    await fill(store);
    await store.put('settings', { id: 'empty', value: null });
    await store.put('exercises', { id: 'press', step: null, step_unit: null, primary_muscles: '[]' });
    const other = await emptyDb();
    await importJson(other, await exportJson(db));
    expect(await exportJson(other)).toBe(await exportJson(db));
  });

  it('refuses an id repeated within a table', async () => {
    await refuses(await spoiled((b) => { b.tables.gyms.push({ ...b.tables.gyms[0] }); }));
  });

  it.each(['exercise_gyms', 'machine_gyms'])('refuses a row of %s under an id that is not its own', async (table) => {
    await refuses(await spoiled((b) => { b.tables[table][0].id = 'other'; }));
  });

  it('refuses a set with both reps and seconds', async () => {
    await refuses(await spoiled((b) => { b.tables.sets[0].seconds = 30; }));
  });

  it('refuses a set with neither reps nor seconds', async () => {
    await refuses(await spoiled((b) => { b.tables.sets[0].reps = null; }));
  });

  it('leaves the database unchanged when writing fails part way', async () => {
    const text = await spoiled(() => {});
    const before = await everything();
    const failing = watchDb(db, ({ call, sql }) => {
      if (call === 'run' && sql.includes('"settings"')) throw new Error('disk full');
    });
    await expect(importJson(failing, text)).rejects.toThrow('disk full');
    expect(await everything()).toEqual(before);
  });
});

describe('mergeRows', () => {
  it('adds new rows, replaces older ones and counts only those', async () => {
    await store.put('gyms', { id: 'a', name: 'a' });
    await store.put('gyms', { id: 'b', name: 'b' });
    const rows = [
      gym('a', { name: 'newer' }),
      gym('b', { name: 'a tie', updated_at: 1000 }),
      gym('c'),
    ];
    expect(await mergeRows(db, 'gyms', rows)).toEqual({ added: 1, updated: 1 });
    expect((await one('gyms', 'a'))!.name).toBe('newer');
    expect((await one('gyms', 'b'))!.name).toBe('b');
  });

  it.each<[string, Row]>([
    ['a bad value', gym('bad', { deleted: 2 })],
    ['a dirty column', gym('bad', { dirty: 0 })],
    ['a repeated id', gym('good')],
  ])('writes none of the rows when one has %s', async (_, bad) => {
    await fill(store);
    const before = await everything();
    await expect(mergeRows(db, 'gyms', [gym('good'), bad])).rejects.toThrow(BadBackupError);
    expect(await everything()).toEqual(before);
  });

  it('refuses a table that is not in the schema', async () => {
    await expect(mergeRows(db, 'sqlite_master', [])).rejects.toThrow(BadBackupError);
  });

  it('writes none of the rows when writing fails part way', async () => {
    let inserts = 0;
    const failing = watchDb(db, ({ call }) => {
      if (call === 'run' && ++inserts > 1) throw new Error('disk full');
    });
    await expect(mergeRows(failing, 'gyms', Array.from({ length: 200 }, (_, i) => gym(`g${i}`)))).rejects.toThrow('disk full');
    expect((await everything()).gyms).toEqual([]);
  });

  it('looks up thousands of rows in batches within the parameter limit', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => gym(`g${i}`));
    const { db: watching, seen } = watched(db);
    expect(await mergeRows(watching, 'gyms', rows)).toEqual({ added: 2500, updated: 0 });
    expect(seen.filter((statement) => statement.sql.startsWith('SELECT')).length).toBeLessThan(10);
    expect(Math.max(...seen.map((statement) => statement.params.length))).toBeLessThanOrEqual(999);
    expect(await mergeRows(db, 'gyms', rows)).toEqual({ added: 0, updated: 0 });
  });
});

describe('exportCsv', () => {
  const HEADER = 'date,gym,exercise,machine,set,weight,unit,reps,seconds';
  const lines = async (): Promise<string[]> => (await exportCsv(db)).split('\r\n').slice(1, -1);

  async function exercise(id: string, name = id): Promise<void> {
    await store.put('exercises', { id, name, kind: 'barbell' });
  }

  async function workout(id: string, date: string, startedAt = 0, gymId: string | null = null): Promise<void> {
    await store.put('workouts', { id, date, started_at: startedAt, gym_id: gymId });
  }

  let sets = 0;
  async function set(workoutId: string, exerciseId: string, more: Record<string, SqlValue> = {}): Promise<string> {
    return store.put('sets', {
      workout_id: workoutId, exercise_id: exerciseId, position: sets++, weight: 100, unit: 'lb', reps: 10,
      ...more,
    });
  }

  it('has only a header line when there are no sets', async () => {
    expect(await exportCsv(db)).toBe(`${HEADER}\r\n`);
  });

  it('has a line for each set, with the weight as entered', async () => {
    await store.put('gyms', { id: 'gymA', name: 'Gym A' });
    await exercise('Squat');
    await store.put('machines', { id: 'm1', exercise_id: 'Squat', name: 'Rack 2' });
    await workout('w1', '2026-03-01', 0, 'gymA');
    await set('w1', 'Squat', { machine_id: 'm1', weight: 62.5, unit: 'kg', reps: 8 });
    await set('w1', 'Squat', { machine_id: 'm1', weight: 0, reps: null, seconds: 45 });
    expect(await exportCsv(db)).toBe(`${HEADER}\r\n`
      + '2026-03-01,Gym A,Squat,Rack 2,1,62.5,kg,8,\r\n'
      + '2026-03-01,Gym A,Squat,Rack 2,2,0,lb,,45\r\n');
  });

  it('leaves out deleted sets and deleted workouts', async () => {
    await exercise('Squat');
    await workout('w1', '2026-03-01');
    await workout('w2', '2026-03-02');
    await set('w1', 'Squat', { reps: 1 });
    await store.remove('sets', await set('w1', 'Squat', { reps: 2 }));
    await set('w2', 'Squat', { reps: 3 });
    await store.remove('workouts', 'w2');
    expect(await lines()).toEqual(['2026-03-01,,Squat,,1,100,lb,1,']);
  });

  it('orders by date, start of workout and position', async () => {
    await exercise('Squat');
    await workout('a', '2026-03-02', 1);
    await workout('b', '2026-03-01', 9);
    await workout('c', '2026-03-01', 2);
    await set('a', 'Squat', { reps: 5, position: 0 });
    await set('b', 'Squat', { reps: 4, position: 0 });
    await set('c', 'Squat', { reps: 3, position: 1 });
    await set('c', 'Squat', { reps: 2, position: 0 });
    expect((await lines()).map((line) => line.split(',')[7])).toEqual(['2', '3', '4', '5']);
  });

  it('counts sets within each exercise of each workout', async () => {
    await exercise('Squat');
    await exercise('Row');
    await workout('w1', '2026-03-01', 1);
    await workout('w2', '2026-03-01', 2);
    for (const name of ['Squat', 'Row', 'Squat']) await set('w1', name);
    await set('w2', 'Squat');
    expect((await lines()).map((line) => [line.split(',')[2], line.split(',')[4]]))
      .toEqual([['Squat', '1'], ['Row', '1'], ['Squat', '2'], ['Squat', '1']]);
  });

  it('keeps the names of deleted gyms, machines and exercises', async () => {
    await store.put('gyms', { id: 'gymA', name: 'Gym A' });
    await exercise('Squat');
    await store.put('machines', { id: 'm1', exercise_id: 'Squat', name: 'Rack 2' });
    await workout('w1', '2026-03-01', 0, 'gymA');
    await set('w1', 'Squat', { machine_id: 'm1' });
    await store.remove('gyms', 'gymA');
    await store.remove('machines', 'm1');
    await store.remove('exercises', 'Squat');
    expect(await lines()).toEqual(['2026-03-01,Gym A,Squat,Rack 2,1,100,lb,10,']);
  });

  it('names the machine that a merged one was merged into', async () => {
    await exercise('Squat');
    await store.put('machines', { id: 'm1', exercise_id: 'Squat' });
    await store.put('machines', { id: 'm2', exercise_id: 'Squat', name: 'Rack 2' });
    await store.mergeMachines('m1', 'm2');
    await workout('w1', '2026-03-01');
    await set('w1', 'Squat', { machine_id: 'm1' });
    expect(await lines()).toEqual(['2026-03-01,,Squat,Rack 2,1,100,lb,10,']);
  });

  it('does not take the name of a machine of another exercise', async () => {
    await exercise('Squat');
    await store.put('machines', { id: 'm2', exercise_id: 'Row', name: 'Row 1' });
    await store.put('machines', { id: 'm1', exercise_id: 'Squat', merged_into: 'm2' });
    await workout('w1', '2026-03-01');
    await set('w1', 'Squat', { machine_id: 'm1' });
    expect(await lines()).toEqual(['2026-03-01,,Squat,,1,100,lb,10,']);
  });

  it('leaves the machine empty when it is unnamed or missing', async () => {
    await exercise('Squat');
    await store.put('machines', { id: 'm1', exercise_id: 'Squat' });
    await workout('w1', '2026-03-01');
    await set('w1', 'Squat', { machine_id: 'm1' });
    await set('w1', 'Squat', { machine_id: 'gone' });
    expect(await lines()).toEqual(['2026-03-01,,Squat,,1,100,lb,10,', '2026-03-01,,Squat,,2,100,lb,10,']);
  });

  it.each([
    ['Curl, "strict"', '"Curl, ""strict"""'],
    ['Curl, strict', '"Curl, strict"'],
    ['The "strict" curl', '"The ""strict"" curl"'],
    ['Curl\nstrict', '"Curl\nstrict"'],
    ['Curl\rstrict', '"Curl\rstrict"'],
    ['=1+1', "'=1+1"],
    ['+Curl', "'+Curl"],
    ['-Curl', "'-Curl"],
    ['@Curl', "'@Curl"],
    ['=A1,B1', `"'=A1,B1"`],
  ])('writes the exercise name %j safely', async (name, field) => {
    await exercise('e', name);
    await workout('w1', '2026-03-01');
    await set('w1', 'e');
    expect(await exportCsv(db)).toBe(`${HEADER}\r\n2026-03-01,,${field},,1,100,lb,10,\r\n`);
  });

  it('guards gym and machine names too', async () => {
    await store.put('gyms', { id: 'gymA', name: '=Gym' });
    await exercise('Squat');
    await store.put('machines', { id: 'm1', exercise_id: 'Squat', name: '@Rack' });
    await workout('w1', '2026-03-01', 0, 'gymA');
    await set('w1', 'Squat', { machine_id: 'm1' });
    expect(await lines()).toEqual(["2026-03-01,'=Gym,Squat,'@Rack,1,100,lb,10,"]);
  });
});

describe('help on a pull-up, a weight below 0', () => {
  const set = { id: 'help', workout_id: 'w1', exercise_id: 'Pullups', position: 1, weight: -52.5, unit: 'lb', reps: 8 };

  it('is exported and imported as it is', async () => {
    await fill(store);
    await store.put('sets', set);
    const other = await emptyDb();
    await importJson(other, await exportJson(db));
    expect(await one('sets', 'help', other)).toMatchObject({ weight: -52.5 });
    expect(await exportCsv(other)).toContain(',-52.5,lb,8,');
  });

  it('is refused on any other exercise', async () => {
    await refuses(await spoiled(({ tables }) => { tables.sets[0].weight = -5; }));
  });
});
