import { beforeEach, describe, expect, it } from 'vitest';
import { setupFor } from '../core/setup';
import type { ExerciseSetup } from '../core/setup';
import library from '../library/exercises.json';
import type { Db } from './db';
import { openNodeDb } from './nodeDb';
import { migrate, TABLES } from './schema';
import { createStore } from './store';
import type { LogSet, Store } from './store';
import { exportJson, importJson } from './transfer';
import { watchDb } from './watchDb';
import type { Statement } from './watchDb';

let db: Db;
let store: Store;
let clock: number;
let ids: number;

const newStore = (on: Db = db): Store => createStore(on, { now: () => clock, newId: () => `id-${++ids}` });

beforeEach(async () => {
  clock = 1000;
  ids = 0;
  db = openNodeDb();
  await migrate(db);
  store = newStore();
  await store.put('gyms', { id: 'gymA', name: 'Gym A' });
  await store.put('gyms', { id: 'gymB', name: 'Gym B' });
  await exercise('bench', 'barbell', 1);
  await exercise('pushUp', 'bodyweight', 1);
  await exercise('hang', 'bodyweight', 1, { measure: 'time' });
  await exercise('legPress', 'machine', 0);
  await exercise('pulldown', 'cable', 0);
});

async function exercise(
  id: string, kind: string, everywhere: number, more: Record<string, string | number> = {},
): Promise<void> {
  await store.put('exercises', { id, name: id, kind, measure: 'reps', everywhere, ...more });
}

async function workout(id: string, gymId: string | null = 'gymA', date = '2026-03-01'): Promise<string> {
  return store.put('workouts', { id, gym_id: gymId, date, started_at: clock });
}

function log(workoutId: string, exerciseId: string, more: Partial<LogSet> = {}, on = store): Promise<string> {
  return on.logSet({
    workoutId, exerciseId, machineId: null, weight: 100, unit: 'lb', reps: 10, seconds: null,
    suggestedReps: null, ...more,
  });
}

const hold = (workoutId: string, seconds: number): Promise<string> =>
  log(workoutId, 'hang', { weight: 0, reps: null, seconds });

type Row = Record<string, string | number | null>;
const rows = (table: string): Promise<Row[]> => db.all<Row>(`SELECT * FROM ${table} ORDER BY rowid`);
const live = async (table: string): Promise<Row[]> => (await rows(table)).filter((row) => row.deleted === 0);
const availableIds = async (gymId: string): Promise<string[]> =>
  (await store.availableAt(gymId)).map((c) => c.id).sort();
const weights = async (exerciseId: string, machineId: string | null = null): Promise<number[][]> =>
  (await store.history({ exerciseId, machineId }, 'lb')).map((s) => s.sets.map((set) => set.weight));
const machineOf = async (setId: string): Promise<string> =>
  (await store.get<{ machine_id: string }>('sets', setId))!.machine_id;

/** The same database, failing on the first statement that starts with the given words. */
const failingOn = (start: string): Db => watchDb(db, ({ sql }) => {
  if (sql.startsWith(start)) throw new Error('disk full');
});

describe('list', () => {
  it('gives what is not deleted, in the order added', async () => {
    await store.put('gyms', { id: 'aaa', name: 'Gym C' });
    await store.remove('gyms', 'gymA');
    expect((await store.list<{ name: string }>('gyms')).map(({ name }) => name)).toEqual(['Gym B', 'Gym C']);
  });

  it('refuses an unknown table', async () => {
    await expect(store.list('local')).rejects.toThrow('Unknown table');
  });
});

describe('transaction', () => {
  it('saves all of the work or none of it', async () => {
    await expect(store.transaction(async (inside) => {
      await inside.put('gyms', { id: 'gymC', name: 'Gym C' });
      throw new Error('no');
    })).rejects.toThrow('no');
    expect(await store.get('gyms', 'gymC')).toBeNull();
    expect(await store.transaction((inside) => inside.put('gyms', { id: 'gymC', name: 'Gym C' }))).toBe('gymC');
    expect(await store.get('gyms', 'gymC')).not.toBeNull();
  });
});

describe('migrate', () => {
  it('creates every table with the shared columns', async () => {
    expect([...TABLES].sort()).toEqual(['body_weights', 'exercise_gyms', 'exercises', 'gyms',
      'machine_gyms', 'machines', 'sets', 'settings', 'visits', 'workouts']);
    for (const table of TABLES) {
      const columns = await db.all<{ name: string }>('SELECT name FROM pragma_table_info(?)', [table]);
      expect(columns.map((c) => c.name)).toEqual(expect.arrayContaining(['id', 'updated_at', 'deleted', 'dirty']));
    }
  });

  it('can be run again without losing anything', async () => {
    await migrate(db);
    expect(await rows('gyms')).toHaveLength(2);
  });

  it('refuses a database from a newer version', async () => {
    await db.run('PRAGMA user_version = 99');
    await expect(migrate(db)).rejects.toThrow(/newer/);
  });

  it('requires a start time for a workout', async () => {
    await expect(store.put('workouts', { date: '2026-03-01' })).rejects.toThrow(/started_at/);
  });

  it('indexes what history and openWorkout read', async () => {
    await workout('w1');
    await log('w1', 'bench');
    const queries: Statement[] = [];
    const recording = newStore(watchDb(db, (statement) => { queries.push(statement); }));
    await recording.openWorkout();
    await recording.history({ exerciseId: 'bench', machineId: null }, 'lb');
    for (const { sql, params } of queries) {
      const plan = await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, params);
      expect(plan.filter((step) => /^SCAN (?!.*USING)/.test(step.detail))).toEqual([]);
    }
  });
});

describe('put, get and remove', () => {
  it('inserts a row under a new id', async () => {
    const id = await store.put('gyms', { name: 'Gym C' });
    expect(await store.get('gyms', id)).toMatchObject({ id, name: 'Gym C', deleted: 0 });
  });

  it('updates only the given columns', async () => {
    await store.put('gyms', { id: 'gymA', lat: 1.5 });
    expect(await store.get('gyms', 'gymA')).toMatchObject({ name: 'Gym A', lat: 1.5 });
  });

  it('marks every write as changed now and not backed up, whatever the caller says', async () => {
    await db.run('UPDATE gyms SET dirty = 0');
    clock = 5000;
    await store.put('gyms', { id: 'gymA', name: 'Gym A2', updated_at: 1, dirty: 0 });
    await store.put('gyms', { id: 'gymC', name: 'Gym C', updated_at: 1, dirty: 0 });
    expect(await store.get('gyms', 'gymA')).toMatchObject({ updated_at: 5000, dirty: 1 });
    expect(await store.get('gyms', 'gymC')).toMatchObject({ updated_at: 5000, dirty: 1 });
  });

  it('marks a removed row deleted and no longer returns it', async () => {
    await db.run('UPDATE gyms SET dirty = 0');
    clock = 5000;
    await store.remove('gyms', 'gymA');
    expect(await store.get('gyms', 'gymA')).toBeNull();
    expect((await rows('gyms'))[0]).toMatchObject({ id: 'gymA', deleted: 1, dirty: 1, updated_at: 5000 });
  });

  it('brings a deleted row back when written again', async () => {
    await store.remove('gyms', 'gymA');
    await store.put('gyms', { id: 'gymA', name: 'Gym A2' });
    expect(await store.get('gyms', 'gymA')).toMatchObject({ name: 'Gym A2', deleted: 0 });
  });

  it('leaves a row deleted when the caller says so', async () => {
    await store.remove('gyms', 'gymA');
    await store.put('gyms', { id: 'gymA', name: 'Gym A2', deleted: 1 });
    expect(await store.get('gyms', 'gymA')).toBeNull();
    expect((await rows('gyms'))[0]).toMatchObject({ name: 'Gym A2', deleted: 1 });
  });

  it('refuses a table that is not in the schema', async () => {
    const table = 'gyms; DROP TABLE gyms';
    await expect(store.put(table, { name: 'x' })).rejects.toThrow(/Unknown table/);
    await expect(store.get(table, 'gymA')).rejects.toThrow(/Unknown table/);
    await expect(store.remove(table, 'gymA')).rejects.toThrow(/Unknown table/);
    await expect(store.get('sqlite_master', 'gymA')).rejects.toThrow(/Unknown table/);
  });

  it('refuses a column that is not in the schema', async () => {
    await expect(store.put('gyms', { id: 'gymA', 'name = name, lat': 1 })).rejects.toThrow(/Unknown column/);
    await expect(store.put('gyms', { name: 'x', colour: 'red' })).rejects.toThrow(/Unknown column/);
  });

  it.each([
    ['exercise_gyms', 'exercise_id', 'bench', { available: 1 }, 'eg|bench|gymA'],
    ['machine_gyms', 'machine_id', 'm1', {}, 'mg|m1|gymA'],
  ])('gives each pair in %s one row, with an id made from the pair', async (table, column, value, more, id) => {
    const row = { [column]: value, gym_id: 'gymA', ...more };
    expect(await store.put(table, row)).toBe(id);
    expect(await store.put(table, row)).toBe(id);
    expect(await store.put(table, { id, ...row })).toBe(id);
    await store.put(table, { id, deleted: 1 });
    const before = await rows(table);
    expect(before).toHaveLength(1);
    await expect(store.put(table, { id: 'other', ...row })).rejects.toThrow(/id/);
    await expect(store.put(table, { id, gym_id: 'gymB' })).rejects.toThrow(/id/);
    expect(await rows(table)).toEqual(before);
  });

  it('dates a change after the row it changes, even with a slow clock', async () => {
    clock = 5000;
    await store.put('gyms', { id: 'gymA', name: 'Gym A2' });
    clock = 200;
    await store.put('gyms', { id: 'gymA', name: 'Gym A3' });
    expect(await store.get('gyms', 'gymA')).toMatchObject({ name: 'Gym A3', updated_at: 5001 });
    await store.remove('gyms', 'gymA');
    expect((await rows('gyms'))[0]).toMatchObject({ deleted: 1, updated_at: 5002 });
    await store.put('gyms', { id: 'gymA' });
    expect(await store.get('gyms', 'gymA')).toMatchObject({ updated_at: 5003 });
  });

  it('starts a new exercise with plates on for a barbell only, unless told otherwise', async () => {
    const plates = async (id: string) => (await store.get<{ plates: number }>('exercises', id))!.plates;
    expect([await plates('bench'), await plates('legPress'), await plates('pushUp')]).toEqual([1, 0, 0]);
    await exercise('smith', 'machine', 0, { plates: 1 });
    await exercise('fixedBar', 'barbell', 1, { plates: 0 });
    expect([await plates('smith'), await plates('fixedBar')]).toEqual([1, 0]);
  });

  it('keeps the plates setting of an exercise through other edits', async () => {
    await store.put('exercises', { id: 'bench', plates: 0 });
    await store.put('exercises', { id: 'bench', kind: 'barbell', name: 'Bench' });
    expect(await store.get('exercises', 'bench')).toMatchObject({ plates: 0 });
  });

  it('stores a value that looks like SQL as text', async () => {
    const name = "'); DROP TABLE gyms; --";
    const id = await store.put('gyms', { name });
    expect(await store.get('gyms', id)).toMatchObject({ name });
  });
});

describe('transaction', () => {
  it('leaves no rows after a failure', async () => {
    await expect(db.transaction(async (tx) => {
      await newStore(tx).put('gyms', { id: 'gymC', name: 'Gym C' });
      throw new Error('stop');
    })).rejects.toThrow('stop');
    expect(await store.get('gyms', 'gymC')).toBeNull();
  });

  it('takes a transaction started inside it into itself', async () => {
    await workout('w1');
    await expect(db.transaction(async (tx) => {
      await log('w1', 'legPress', {}, newStore(tx));
      await log('w1', 'legPress', {}, newStore(tx));
      throw new Error('stop');
    })).rejects.toThrow('stop');
    expect(await rows('sets')).toEqual([]);
    expect(await rows('machines')).toEqual([]);
  });

  it('keeps nothing when a failure inside it is caught', async () => {
    await expect(db.transaction(async (tx) => {
      await newStore(tx).put('gyms', { id: 'gymC', name: 'Gym C' });
      await tx.transaction(() => Promise.reject(new Error('inner'))).catch(() => {});
    })).rejects.toThrow('inner');
    expect(await store.get('gyms', 'gymC')).toBeNull();
  });

  it('works again after a failure', async () => {
    await db.transaction(() => Promise.reject(new Error('stop'))).catch(() => {});
    await db.transaction((tx) => newStore(tx).put('gyms', { id: 'gymC', name: 'Gym C' }));
    expect(await store.get('gyms', 'gymC')).not.toBeNull();
  });
});

describe('openWorkout', () => {
  it('is null with no workout', async () => {
    expect(await store.openWorkout()).toBeNull();
  });

  it('returns the workout with the time of its last set until it is ended', async () => {
    await workout('w1');
    expect(await store.openWorkout()).toEqual(
      { id: 'w1', gym_id: 'gymA', started_at: 1000, last_set_at: null });
    clock = 2000;
    await log('w1', 'bench');
    clock = 3000;
    await log('w1', 'bench');
    expect(await store.openWorkout()).toMatchObject({ id: 'w1', last_set_at: 3000 });
    await store.put('workouts', { id: 'w1', ended_at: 4000 });
    expect(await store.openWorkout()).toBeNull();
  });

  it('ignores a deleted workout', async () => {
    await workout('w1');
    await store.remove('workouts', 'w1');
    expect(await store.openWorkout()).toBeNull();
  });

  it('ignores a deleted set when timing the last one', async () => {
    await workout('w1');
    clock = 2000;
    await log('w1', 'bench');
    clock = 3000;
    await store.remove('sets', await log('w1', 'bench'));
    expect(await store.openWorkout()).toMatchObject({ last_set_at: 2000 });
  });

  it('prefers the workout started last', async () => {
    await workout('w1');
    clock = 2000;
    await workout('w2');
    clock = 1500;
    await workout('w3');
    expect(await store.openWorkout()).toMatchObject({ id: 'w2' });
  });
});

describe('logSet', () => {
  it('saves a set that a new store on the same database returns', async () => {
    await workout('w1');
    await log('w1', 'bench', { weight: 135, reps: 8, suggestedReps: 9 });
    expect(await newStore().history({ exerciseId: 'bench', machineId: null }, 'lb')).toEqual(
      [{ date: '2026-03-01', sets: [{ weight: 135, reps: 8, suggestedReps: 9 }] }]);
  });

  it('refuses a deleted workout', async () => {
    await workout('w1');
    await store.remove('workouts', 'w1');
    await expect(log('w1', 'bench')).rejects.toThrow(/workout/);
  });

  it('refuses an unknown exercise', async () => {
    await workout('w1');
    await expect(log('w1', 'nothing')).rejects.toThrow(/exercise/);
  });

  it('refuses a machine of another exercise', async () => {
    await workout('w1');
    await store.put('machines', { id: 'm1', exercise_id: 'pulldown' });
    await expect(log('w1', 'legPress', { machineId: 'm1' })).rejects.toThrow(/machine/);
  });

  it('saves nothing when a write fails part way', async () => {
    await workout('w1');
    const failing = newStore(failingOn('INSERT INTO "sets"'));
    await expect(failing.logSet({
      workoutId: 'w1', exerciseId: 'legPress', machineId: null, weight: 100, unit: 'lb', reps: 10,
      seconds: null, suggestedReps: null,
    })).rejects.toThrow('disk full');
    for (const table of ['machines', 'machine_gyms', 'exercise_gyms', 'sets']) {
      expect(await rows(table)).toEqual([]);
    }
  });

  it('refuses a set with neither reps nor seconds, and saves nothing', async () => {
    await workout('w1');
    await expect(log('w1', 'legPress', { reps: null, seconds: null })).rejects.toThrow(/reps or seconds/);
    for (const table of ['machines', 'machine_gyms', 'exercise_gyms', 'sets']) {
      expect(await rows(table)).toEqual([]);
    }
  });

  it('refuses a set with both reps and seconds, and saves nothing', async () => {
    await workout('w1');
    await expect(log('w1', 'legPress', { reps: 10, seconds: 30 })).rejects.toThrow(/reps or seconds/);
    for (const table of ['machines', 'machine_gyms', 'exercise_gyms', 'sets']) {
      expect(await rows(table)).toEqual([]);
    }
  });

  it('creates one unnamed machine and reuses it', async () => {
    await workout('w1');
    const first = await log('w1', 'legPress');
    const second = await log('w1', 'legPress');
    expect(await machineOf(second)).toBe(await machineOf(first));
    expect(await rows('machines')).toMatchObject([{ exercise_id: 'legPress', name: null }]);
    expect(await rows('machine_gyms')).toMatchObject([{ gym_id: 'gymA' }]);
  });

  it('does the same for a cable exercise', async () => {
    await workout('w1');
    expect(await machineOf(await log('w1', 'pulldown'))).not.toBeNull();
  });

  it('gives a free-weight set no machine', async () => {
    await workout('w1');
    expect(await machineOf(await log('w1', 'bench'))).toBeNull();
    expect(await rows('machines')).toEqual([]);
  });

  it('tells which unnamed machine the next set goes to, without making one', async () => {
    expect(await store.unnamedAt('legPress', 'gymA')).toBeNull();
    expect(await rows('machines')).toHaveLength(0);
    await workout('w', 'gymA');
    await log('w', 'legPress');
    const [{ id }] = await rows('machines');
    expect(await store.unnamedAt('legPress', 'gymA')).toBe(id);
    expect(await store.unnamedAt('legPress', 'gymB')).toBeNull();
  });

  it('picks the unnamed machine with the lowest id, whichever was saved first', async () => {
    for (const id of ['m-b', 'm-a']) {
      await store.put('machines', { id, exercise_id: 'legPress' });
      await store.put('machine_gyms', { machine_id: id, gym_id: 'gymA' });
    }
    await workout('w1');
    expect(await machineOf(await log('w1', 'legPress'))).toBe('m-a');
  });

  it('gives the unnamed machine an id made from the exercise and gym, the same on every phone', async () => {
    await workout('w1');
    await workout('w2', null);
    expect(await machineOf(await log('w1', 'legPress'))).toBe('um|legPress|gymA');
    expect(await machineOf(await log('w2', 'legPress'))).toBe('um|legPress|');
  });

  it.each<[string, () => Promise<unknown>]>([
    ['named', () => store.put('machines', { id: 'um|legPress|gymA', name: 'Press 1' })],
    ['deleted', () => store.remove('machines', 'um|legPress|gymA')],
    ['merged into one since deleted', async () => {
      await store.put('machines', { id: 'm1', exercise_id: 'legPress', name: 'Press 1' });
      await store.mergeMachines('um|legPress|gymA', 'm1');
      await store.remove('machines', 'm1');
    }],
  ])('makes one other machine when the unnamed one was %s', async (_, change) => {
    await workout('w1');
    await log('w1', 'legPress');
    await change();
    const other = await machineOf(await log('w1', 'legPress', { weight: 300 }));
    expect(other).not.toBe('um|legPress|gymA');
    expect(await machineOf(await log('w1', 'legPress', { weight: 310 }))).toBe(other);
    expect(await weights('legPress', other)).toEqual([[300, 310]]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['named', () => store.put('machines', { id: 'um|legPress|', name: 'Press 1' })],
    ['deleted', () => store.remove('machines', 'um|legPress|')],
  ])('makes one other machine when the unnamed one with no gym was %s', async (_, change) => {
    await workout('w1', null);
    await log('w1', 'legPress');
    await change();
    const other = await machineOf(await log('w1', 'legPress'));
    expect(other).not.toBe('um|legPress|');
    expect(await machineOf(await log('w1', 'legPress'))).toBe(other);
  });

  it('keeps using an unnamed machine that was merged, whose sets show on the other', async () => {
    await workout('w1');
    await log('w1', 'legPress', { weight: 200 });
    await store.put('machines', { id: 'm1', exercise_id: 'legPress', name: 'Press 1' });
    await store.mergeMachines('um|legPress|gymA', 'm1');
    await log('w1', 'legPress', { weight: 210 });
    expect(await rows('machines')).toHaveLength(2);
    expect(await weights('legPress', 'm1')).toEqual([[200, 210]]);
  });

  it('with no gym, never uses an imported machine or another without a gym', async () => {
    await store.put('machines', { id: 'fn-m-legPress', exercise_id: 'legPress' });
    await store.put('machines', { id: 'a', exercise_id: 'legPress' });
    await workout('w1', null);
    expect(await machineOf(await log('w1', 'legPress'))).toBe('um|legPress|');
  });

  it('brings the unnamed machine back to a gym it was taken from', async () => {
    await workout('w1');
    await log('w1', 'legPress');
    await store.remove('machine_gyms', 'mg|um|legPress|gymA|gymA');
    expect(await machineOf(await log('w1', 'legPress'))).toBe('um|legPress|gymA');
    expect(await live('machine_gyms')).toHaveLength(1);
  });

  it('refuses a machine merged into one that was deleted, where the set would not be seen', async () => {
    await store.put('machines', { id: 'm1', exercise_id: 'legPress' });
    await store.put('machines', { id: 'm2', exercise_id: 'legPress' });
    await store.mergeMachines('m1', 'm2');
    await store.remove('machines', 'm2');
    await workout('w1');
    await expect(log('w1', 'legPress', { machineId: 'm1' })).rejects.toThrow(/No machine/);
  });

  it('creates another unnamed machine at another gym', async () => {
    await workout('w1', 'gymA');
    await workout('w2', 'gymB');
    expect(await machineOf(await log('w2', 'legPress'))).not.toBe(await machineOf(await log('w1', 'legPress')));
  });

  it('does not choose a named machine by itself', async () => {
    await workout('w1');
    await store.put('machines', { id: 'm1', exercise_id: 'legPress', name: 'Press 1' });
    await store.put('machine_gyms', { machine_id: 'm1', gym_id: 'gymA' });
    expect(await machineOf(await log('w1', 'legPress'))).not.toBe('m1');
  });

  it('does not reuse an unnamed machine that has no gym when at a gym', async () => {
    await workout('w1');
    await store.put('machines', { id: 'm1', exercise_id: 'legPress' });
    expect(await machineOf(await log('w1', 'legPress'))).not.toBe('m1');
  });

  it('does not reuse a deleted machine', async () => {
    await workout('w1');
    const first = await machineOf(await log('w1', 'legPress'));
    await store.remove('machines', first);
    expect(await machineOf(await log('w1', 'legPress'))).not.toBe(first);
  });

  it('with no gym, reuses one unlinked unnamed machine and marks nothing available', async () => {
    await workout('w1', 'gymA');
    await workout('w2', null);
    const atGym = await machineOf(await log('w1', 'legPress'));
    const first = await machineOf(await log('w2', 'legPress'));
    expect(first).not.toBe(atGym);
    expect(await machineOf(await log('w2', 'legPress'))).toBe(first);
    await log('w2', 'bench');
    expect(await rows('machine_gyms')).toHaveLength(1);
    expect(await rows('exercise_gyms')).toHaveLength(1);
  });

  it('links a given machine to the gym once', async () => {
    await workout('w1', 'gymB');
    await store.put('machines', { id: 'm1', exercise_id: 'legPress', name: 'Press 1' });
    await log('w1', 'legPress', { machineId: 'm1' });
    await log('w1', 'legPress', { machineId: 'm1' });
    expect(await rows('machine_gyms')).toMatchObject([{ machine_id: 'm1', gym_id: 'gymB' }]);
  });

  it('brings back a removed gym link instead of adding one', async () => {
    await workout('w1');
    const machine = await machineOf(await log('w1', 'legPress'));
    await store.remove('machine_gyms', String((await rows('machine_gyms'))[0].id));
    await log('w1', 'legPress', { machineId: machine });
    expect(await rows('machine_gyms')).toMatchObject([{ machine_id: machine, deleted: 0 }]);
  });

  it('makes a machine exercise available at that gym and no other', async () => {
    await workout('w1');
    await log('w1', 'legPress');
    expect(await availableIds('gymA')).toContain('legPress');
    expect(await availableIds('gymB')).not.toContain('legPress');
  });

  it('brings a hidden exercise back without a second row', async () => {
    await workout('w1');
    await store.put('exercise_gyms', { exercise_id: 'bench', gym_id: 'gymA', available: 0 });
    await log('w1', 'bench');
    expect(await availableIds('gymA')).toContain('bench');
    expect(await rows('exercise_gyms')).toHaveLength(1);
  });

  it('brings back a removed availability row instead of adding one', async () => {
    await workout('w1');
    await log('w1', 'legPress');
    await store.remove('exercise_gyms', String((await rows('exercise_gyms'))[0].id));
    await log('w1', 'legPress');
    expect(await rows('exercise_gyms')).toMatchObject([{ available: 1, deleted: 0 }]);
  });
});

describe('history', () => {
  it('shares a free-weight history across gyms', async () => {
    await workout('w1', 'gymA', '2026-03-01');
    await workout('w2', 'gymB', '2026-03-03');
    await log('w1', 'bench', { weight: 100 });
    await log('w2', 'bench', { weight: 110 });
    expect(await weights('bench')).toEqual([[100], [110]]);
  });

  it('keeps two machines for one exercise apart', async () => {
    await workout('w1');
    await store.put('machines', { id: 'm1', exercise_id: 'legPress', name: 'Press 1' });
    await store.put('machines', { id: 'm2', exercise_id: 'legPress', name: 'Press 2' });
    await log('w1', 'legPress', { machineId: 'm1', weight: 200 });
    await log('w1', 'legPress', { machineId: 'm2', weight: 300 });
    expect(await weights('legPress', 'm1')).toEqual([[200]]);
    expect(await weights('legPress', 'm2')).toEqual([[300]]);
  });

  it('converts to the unit asked for', async () => {
    await workout('w1');
    await log('w1', 'bench', { weight: 50, unit: 'kg' });
    expect((await weights('bench'))[0][0]).toBeCloseTo(110.23, 2);
  });

  it('is oldest first by workout date, not by when it was entered', async () => {
    await workout('w1', 'gymA', '2026-03-05');
    await log('w1', 'bench', { weight: 120 });
    clock = 2000;
    await workout('w2', 'gymA', '2026-03-01');
    await log('w2', 'bench', { weight: 100 });
    expect((await store.history({ exerciseId: 'bench', machineId: null }, 'lb')).map((s) => s.date))
      .toEqual(['2026-03-01', '2026-03-05']);
  });

  it('has one session for each workout on a day, earliest first', async () => {
    clock = 2000;
    await workout('evening');
    await log('evening', 'bench', { weight: 120 });
    clock = 1000;
    await workout('morning');
    await log('morning', 'bench', { weight: 100 });
    expect(await weights('bench')).toEqual([[100], [120]]);
  });

  it('keeps sets in position order', async () => {
    await workout('w1');
    const first = await log('w1', 'bench', { weight: 50 });
    await log('w1', 'bench', { weight: 60 });
    await store.put('sets', { id: first, position: 5 });
    expect(await weights('bench')).toEqual([[60, 50]]);
  });

  it('drops a deleted set and keeps its row, marked', async () => {
    await workout('w1');
    await log('w1', 'bench', { weight: 100 });
    const second = await log('w1', 'bench', { weight: 110 });
    await db.run('UPDATE sets SET dirty = 0');
    await store.remove('sets', second);
    expect(await weights('bench')).toEqual([[100]]);
    expect((await rows('sets'))[1]).toMatchObject({ id: second, deleted: 1, dirty: 1 });
  });

  it('leaves out a session with no sets left', async () => {
    await workout('w1');
    await store.remove('sets', await log('w1', 'bench'));
    expect(await weights('bench')).toEqual([]);
  });

  it('leaves out a deleted workout', async () => {
    await workout('w1');
    await log('w1', 'bench');
    await store.remove('workouts', 'w1');
    expect(await weights('bench')).toEqual([]);
  });

  it('leaves out a deleted machine', async () => {
    await workout('w1');
    const machine = await machineOf(await log('w1', 'legPress'));
    await store.remove('machines', machine);
    expect(await weights('legPress', machine)).toEqual([]);
  });

  it('leaves out timed sets', async () => {
    await workout('w1');
    await hold('w1', 30);
    expect(await weights('hang')).toEqual([]);
  });

  it('leaves out the given workout, but not another on the same day', async () => {
    await workout('morning');
    await log('morning', 'bench', { weight: 100 });
    clock = 2000;
    await workout('evening');
    const of = { exerciseId: 'bench', machineId: null, exceptWorkoutId: 'evening' };
    const atStart = await store.history(of, 'lb');
    await log('evening', 'bench', { weight: 120 });
    expect(await store.history(of, 'lb')).toEqual(atStart);
    expect(atStart).toMatchObject([{ sets: [{ weight: 100 }] }]);
  });

  it('marks the sets it converts, and only those', async () => {
    await workout('w1');
    await log('w1', 'bench', { weight: 50, unit: 'kg' });
    await log('w1', 'bench', { weight: 110, unit: 'lb' });
    const [{ sets }] = await store.history({ exerciseId: 'bench', machineId: null }, 'lb');
    expect(sets[0]).toEqual({ weight: expect.closeTo(110.231, 3), reps: 10, suggestedReps: null, converted: true });
    expect(sets[1]).toEqual({ weight: 110, reps: 10, suggestedReps: null });
  });

  it.each(['legPress', 'pulldown'])('asks for a machine for %s', async (exerciseId) => {
    await expect(store.history({ exerciseId, machineId: null }, 'lb')).rejects.toThrow(/needs a machine/);
  });
});

describe('lastElsewhere', () => {
  const press = (machineId: string | null) => ({ exerciseId: 'legPress', machineId });
  const elsewhere = async (machineId: string | null, exceptWorkoutId?: string) => {
    const session = await store.lastElsewhere({ ...press(machineId), exceptWorkoutId }, 'lb');
    return session && [session.date, ...session.sets.map((set) => set.weight)];
  };
  const on = (workoutId: string, machineId: string, weight: number, more: Partial<LogSet> = {}) =>
    log(workoutId, 'legPress', { machineId, weight, ...more });

  beforeEach(async () => {
    for (const id of ['m1', 'm2', 'm3']) await store.put('machines', { id, exercise_id: 'legPress', name: id });
    await workout('w1', 'gymA', '2026-03-01');
    await workout('w2', 'gymB', '2026-03-05');
  });

  it('is the last session on the other machine used last', async () => {
    await on('w2', 'm2', 150);
    await on('w2', 'm2', 160);
    await on('w1', 'm1', 200);                            // entered later, for an earlier day
    expect(await elsewhere('m3')).toEqual(['2026-03-05', 150, 160]);
    expect(await elsewhere('m2')).toEqual(['2026-03-01', 200]);
  });

  it('holds the sets of one machine when a workout used two', async () => {
    await on('w1', 'm1', 200);
    await on('w1', 'm2', 150);
    expect(await elsewhere('m3')).toEqual(['2026-03-01', 150]);
  });

  it('is null with nothing on another machine', async () => {
    expect(await elsewhere('m1')).toBeNull();
    await on('w1', 'm1', 200);
    expect(await elsewhere('m1')).toBeNull();
  });

  it('takes every machine as another when this one is not added yet', async () => {
    await on('w1', 'm1', 200);
    expect(await elsewhere(null)).toEqual(['2026-03-01', 200]);
  });

  it('takes merged machines as one', async () => {
    await on('w1', 'm1', 200);
    await on('w1', 'm2', 210);
    await store.mergeMachines('m1', 'm2');
    expect(await elsewhere('m1')).toBeNull();
    expect(await elsewhere('m2')).toBeNull();
    expect(await elsewhere('m3')).toEqual(['2026-03-01', 200, 210]);
  });

  it('leaves out deleted sets, workouts and machines, and gives a deleted machine nothing', async () => {
    await on('w1', 'm1', 200);
    const set = await on('w2', 'm2', 150);
    await store.remove('sets', set);
    expect(await elsewhere('m3')).toEqual(['2026-03-01', 200]);
    await store.put('sets', { id: set });
    await store.remove('workouts', 'w2');
    expect(await elsewhere('m3')).toEqual(['2026-03-01', 200]);
    await store.put('workouts', { id: 'w2' });
    expect(await elsewhere('m3')).toEqual(['2026-03-05', 150]);
    await store.remove('machines', 'm2');
    expect(await elsewhere('m3')).toEqual(['2026-03-01', 200]);
    expect(await elsewhere('m2')).toBeNull();
  });

  it('leaves out sets of 0 reps and timed sets', async () => {
    await on('w1', 'm1', 200);
    await on('w2', 'm2', 150, { reps: 0 });
    await on('w2', 'm2', 150, { reps: null, seconds: 30 });
    expect(await elsewhere('m3')).toEqual(['2026-03-01', 200]);
  });

  it('can leave out the workout in progress', async () => {
    await on('w1', 'm1', 200);
    await on('w2', 'm2', 150);
    expect(await elsewhere('m3', 'w2')).toEqual(['2026-03-01', 200]);
  });

  it('never comes from another exercise, even with the same muscles', async () => {
    for (const id of ['press', 'fly']) await exercise(id, 'machine', 0, { primary_muscles: '["chest"]' });
    await log('w1', 'press', { weight: 140 });
    expect(await store.lastElsewhere({ exerciseId: 'fly', machineId: null }, 'lb')).toBeNull();
  });

  it('is null for an exercise without machines', async () => {
    await log('w1', 'bench');
    await log('w1', 'pushUp', { weight: 0 });
    for (const exerciseId of ['bench', 'pushUp']) {
      expect(await store.lastElsewhere({ exerciseId, machineId: null }, 'lb')).toBeNull();
    }
  });

  it('converts to the unit asked for, and marks it', async () => {
    await on('w1', 'm1', 100, { unit: 'kg' });
    const session = await store.lastElsewhere(press('m2'), 'lb');
    expect(session?.sets).toEqual([{ weight: expect.closeTo(220.46, 2), reps: 10, suggestedReps: null, converted: true }]);
  });
});

describe('holds', () => {
  it('lists the seconds of each session, oldest first', async () => {
    await workout('w1', 'gymA', '2026-03-05');
    await workout('w2', 'gymB', '2026-03-01');
    await hold('w1', 40);
    await hold('w1', 35);
    await hold('w2', 30);
    expect(await store.holds({ exerciseId: 'hang', machineId: null })).toEqual(
      [{ date: '2026-03-01', seconds: [30] }, { date: '2026-03-05', seconds: [40, 35] }]);
  });

  it('leaves out rep sets, deleted sets and deleted workouts', async () => {
    await workout('w1');
    await log('w1', 'hang');
    await store.remove('sets', await hold('w1', 30));
    await workout('w2');
    await hold('w2', 30);
    await store.remove('workouts', 'w2');
    expect(await store.holds({ exerciseId: 'hang', machineId: null })).toEqual([]);
  });
});

describe('the machine of a hold', () => {
  beforeEach(async () => {
    await workout('w1');
    for (const [id, seconds] of [['m1', 30], ['m2', 40]] as const) {
      await store.put('machines', { id, exercise_id: 'hang' });
      await log('w1', 'hang', { machineId: id, weight: 0, reps: null, seconds });
    }
  });

  it('counts for an exercise that uses machines, which needs one', async () => {
    await store.put('exercises', { id: 'hang', kind: 'machine' });
    expect(await store.holds({ exerciseId: 'hang', machineId: 'm1' })).toEqual([{ date: '2026-03-01', seconds: [30] }]);
    await expect(store.holds({ exerciseId: 'hang', machineId: null })).rejects.toThrow('needs a machine');
  });

  it('does not count for any other exercise', async () => {
    expect(await store.holds({ exerciseId: 'hang', machineId: 'm1' })).toEqual([{ date: '2026-03-01', seconds: [30, 40] }]);
  });
});

describe('holds of a workout in progress', () => {
  it('can be left out', async () => {
    await workout('w1');
    await hold('w1', 30);
    await workout('w2');
    await hold('w2', 40);
    expect(await store.holds({ exerciseId: 'hang', machineId: null, exceptWorkoutId: 'w2' }))
      .toEqual([{ date: '2026-03-01', seconds: [30] }]);
  });
});

describe('exerciseDates', () => {
  it('lists each date once, oldest first, on any machine', async () => {
    await workout('w1', 'gymA', '2026-03-05');
    await workout('w2', 'gymB', '2026-03-01');
    await workout('w3', 'gymA', '2026-03-05');
    for (const id of ['w1', 'w1', 'w2', 'w3']) await log(id, 'legPress');
    await log('w2', 'bench');
    expect(await store.exerciseDates('legPress')).toEqual(['2026-03-01', '2026-03-05']);
  });

  it('counts timed sets and leaves out deleted sets and workouts', async () => {
    await workout('w1', 'gymA', '2026-03-01');
    await hold('w1', 30);
    await workout('w2', 'gymA', '2026-03-02');
    await store.remove('sets', await hold('w2', 30));
    await workout('w3', 'gymA', '2026-03-03');
    await hold('w3', 30);
    await store.remove('workouts', 'w3');
    expect(await store.exerciseDates('hang')).toEqual(['2026-03-01']);
  });

  it('leaves out sets of 0 reps or 0 seconds, which train nothing', async () => {
    await workout('w1');
    await log('w1', 'bench', { reps: 0 });
    await hold('w1', 0);
    expect(await store.exerciseDates('bench')).toEqual([]);
    expect(await store.exerciseDates('hang')).toEqual([]);
  });

  it('can leave out a workout, but not another on the same day', async () => {
    await workout('w1', 'gymA', '2026-03-01');
    await workout('w2', 'gymA', '2026-03-01');
    await workout('w3', 'gymA', '2026-03-04');
    for (const id of ['w1', 'w2', 'w3']) await log(id, 'bench');
    expect(await store.exerciseDates('bench', 'w3')).toEqual(['2026-03-01']);
    expect(await store.exerciseDates('bench', 'w2')).toEqual(['2026-03-01', '2026-03-04']);
  });
});

describe('muscleDates', () => {
  const trains = (id: string, primary: string[], secondary: string[] = []) => store.put('exercises', {
    id, primary_muscles: JSON.stringify(primary), secondary_muscles: JSON.stringify(secondary),
  });
  const on = async (date: string, exerciseId: string, more: Partial<LogSet> = {}): Promise<string> =>
    log(await workout(`w-${date}`, 'gymA', date), exerciseId, more);

  beforeEach(async () => {
    await trains('bench', ['chest'], ['triceps']);
    await trains('pushUp', ['triceps', 'chest']);
    await trains('legPress', ['quadriceps']);
    await trains('pulldown', ['lats'], ['biceps']);
  });

  it('lists each date that a main muscle was trained on, by any exercise, oldest first', async () => {
    await on('2026-03-05', 'bench');
    await on('2026-03-05', 'pushUp');
    await on('2026-03-01', 'pushUp');
    await on('2026-03-03', 'legPress');
    expect(await store.muscleDates('bench')).toEqual(['2026-03-01', '2026-03-05']);
  });

  it('leaves out exercises that only help with the muscle', async () => {
    await exercise('curl', 'dumbbell', 1, { primary_muscles: '["biceps"]' });
    await on('2026-03-01', 'curl');
    await on('2026-03-03', 'pulldown');
    expect(await store.muscleDates('curl')).toEqual(['2026-03-01']);
  });

  it('takes the lats, middle back and traps as one', async () => {
    await exercise('row', 'barbell', 1, { primary_muscles: '["middle back"]' });
    await exercise('shrug', 'barbell', 1, { primary_muscles: '["traps"]' });
    await on('2026-03-01', 'row');
    await on('2026-03-03', 'shrug');
    await on('2026-03-05', 'pulldown');
    for (const id of ['row', 'shrug', 'pulldown']) {
      expect(await store.muscleDates(id)).toEqual(['2026-03-01', '2026-03-03', '2026-03-05']);
    }
  });

  it('is null for an exercise with no main muscles, whose own dates count instead', async () => {
    await on('2026-03-01', 'hang', { reps: null, seconds: 30 });
    expect(await store.muscleDates('hang')).toBeNull();
    expect(await store.muscleDates('nothing')).toBeNull();
  });

  it('counts holds and exercises since deleted, but no empty or deleted sets', async () => {
    await on('2026-03-01', 'pushUp', { reps: null, seconds: 30 });
    await on('2026-03-02', 'pushUp', { reps: 0 });
    await on('2026-03-03', 'pushUp', { reps: null, seconds: 0 });
    await store.remove('sets', await on('2026-03-04', 'pushUp'));
    await on('2026-03-05', 'pushUp');
    await store.remove('workouts', 'w-2026-03-05');
    await store.remove('exercises', 'pushUp');
    expect(await store.muscleDates('bench')).toEqual(['2026-03-01']);
  });

  it('can leave out a workout', async () => {
    await on('2026-03-01', 'pushUp');
    await on('2026-03-04', 'pushUp');
    expect(await store.muscleDates('bench', 'w-2026-03-04')).toEqual(['2026-03-01']);
  });
});

describe('sets on a deleted machine', () => {
  it('still count in done and holds', async () => {
    await workout('w1');
    await store.put('machines', { id: 'm1', exercise_id: 'hang' });
    await log('w1', 'hang', { machineId: 'm1', weight: 0, reps: null, seconds: 30 });
    await store.remove('machines', 'm1');
    expect(await store.done('2026-03-01')).toEqual([{ exerciseId: 'hang', date: '2026-03-01' }]);
    expect(await store.holds({ exerciseId: 'hang', machineId: null })).toEqual([{ date: '2026-03-01', seconds: [30] }]);
  });
});

describe('availableAt', () => {
  it('lists Everywhere exercises as candidates', async () => {
    await store.put('exercises', {
      id: 'bench', primary_muscles: '["chest"]', secondary_muscles: '["triceps"]', common: 3,
    });
    expect((await store.availableAt('gymA')).find((c) => c.id === 'bench')).toEqual(
      { id: 'bench', name: 'bench', primary: ['chest'], secondary: ['triceps'], common: 3 });
    expect(await availableIds('gymA')).toEqual(['bench', 'hang', 'pushUp']);
  });

  it('adds what was added at that gym only', async () => {
    await store.put('exercise_gyms', { exercise_id: 'legPress', gym_id: 'gymA', available: 1 });
    expect(await availableIds('gymA')).toContain('legPress');
    expect(await availableIds('gymB')).not.toContain('legPress');
  });

  it('hides an Everywhere exercise at one gym only', async () => {
    await store.put('exercise_gyms', { exercise_id: 'bench', gym_id: 'gymA', available: 0 });
    expect(await availableIds('gymA')).not.toContain('bench');
    expect(await availableIds('gymB')).toContain('bench');
  });

  it('ignores removed links', async () => {
    const added = await store.put('exercise_gyms', { exercise_id: 'legPress', gym_id: 'gymA', available: 1 });
    const hidden = await store.put('exercise_gyms', { exercise_id: 'bench', gym_id: 'gymA', available: 0 });
    await store.remove('exercise_gyms', added);
    await store.remove('exercise_gyms', hidden);
    expect(await availableIds('gymA')).toEqual(['bench', 'hang', 'pushUp']);
  });

  it('leaves out a deleted exercise', async () => {
    await store.remove('exercises', 'bench');
    expect(await availableIds('gymA')).not.toContain('bench');
  });
});

describe('listAt', () => {
  const listed = async (gymId: string | null) => {
    const { added, hidden } = await store.listAt(gymId);
    return [[...added].sort(), [...hidden].sort()];
  };

  it('tells what was put there by hand from what logging put there, and from what is everywhere', async () => {
    await workout('w1');
    await log('w1', 'legPress');
    await log('w1', 'bench');
    await store.put('exercise_gyms', { exercise_id: 'pulldown', gym_id: 'gymA', available: 1 });
    expect(await availableIds('gymA')).toEqual(['bench', 'hang', 'legPress', 'pulldown', 'pushUp']);
    expect(await listed('gymA')).toEqual([['pulldown'], []]);
    expect(await listed('gymB')).toEqual([[], []]);
    expect(await listed(null)).toEqual([[], []]);
  });

  it('stays so when a set is taken back and logged again, or the workout moves', async () => {
    await workout('w1');
    await log('w1', 'legPress');
    for (const gymId of ['gymB', 'gymA', 'gymB', 'gymA']) await store.moveWorkout('w1', gymId);
    expect(await availableIds('gymA')).toContain('legPress');
    expect(await listed('gymA')).toEqual([[], []]);
  });

  it('has the exercises they made apart, at every place', async () => {
    await exercise('own', 'machine', 0, { custom: 1 });
    expect(await listed('gymA')).toEqual([[], []]);
    for (const gymId of ['gymA', null]) expect((await store.listAt(gymId)).made).toEqual(new Set(['own']));
  });

  it('has what was marked as not there, until that is undone', async () => {
    const hidden = await store.hideAt('legPress', null, 'gymA');
    expect(await listed('gymA')).toEqual([[], ['legPress']]);
    expect(await listed('gymB')).toEqual([[], []]);
    await store.undoHide(hidden);
    expect(await listed('gymA')).toEqual([[], []]);
  });

  it('tells what an import put on the list of Home, which is dated 0, from what logging put there', async () => {
    await store.put('gyms', { id: 'home', name: 'Home' });
    await createStore(db, { now: () => 0, newId: () => 'none' }).put('exercise_gyms', { exercise_id: 'hang', gym_id: 'home', available: 1 });
    await workout('w1', 'home');
    await log('w1', 'bench');
    await hold('w1', 30);
    await store.put('exercise_gyms', { exercise_id: 'pushUp', gym_id: 'home', available: 1 });
    expect((await store.listAt('home')).imported).toEqual(new Set(['hang']));
    await store.put('exercise_gyms', { exercise_id: 'hang', gym_id: 'home', available: 1 });
    expect((await store.listAt('home')).imported).toEqual(new Set());
  });

  describe('an import that was taken back and brought again', () => {
    const HANG = { exercise_id: 'hang', gym_id: 'home' };
    const isImported = async () => (await store.listAt('home')).imported.has('hang');
    // As the import writes and removes its rows: just after the last change.
    const imports = () => createStore(db, { now: () => 0, newId: () => 'none' }).put('exercise_gyms', { ...HANG, available: 1 });
    const removes = () => createStore(db, { now: () => 0, newId: () => 'none' }).remove('exercise_gyms', 'eg|hang|home');
    const logs = async (id: string) => {
      await workout(id, 'home');
      await store.logSet({ workoutId: id, exerciseId: 'hang', machineId: null, weight: 0, unit: 'lb', reps: null, seconds: 30, suggestedReps: null });
    };
    beforeEach(() => store.put('gyms', { id: 'home', name: 'Home' }));

    it('still put its exercises on the list of Home', async () => {
      await imports();
      for (const time of [2, 4]) {
        await removes();
        expect(await isImported()).toBe(false);
        await imports();
        expect(await store.get('exercise_gyms', 'eg|hang|home')).toMatchObject({ updated_at: time });
        expect(await isImported()).toBe(true);
      }
    });

    it('is told from a set logged at Home, also one whose workout was moved away and back', async () => {
      await logs('w1');
      expect(await isImported()).toBe(false);
      for (const gymId of ['gymA', 'home', 'gymA', 'home']) await store.moveWorkout('w1', gymId);
      expect((await store.listAt('home')).added).toEqual(new Set(['hang']));
      expect(await isImported()).toBe(false);
    });

    it('is told from a set logged at Home after it was taken back', async () => {
      await imports();
      await removes();
      await logs('w1');
      expect((await store.listAt('home')).added).toEqual(new Set(['hang']));
      expect(await isImported()).toBe(false);
    });

    it('counts after a set logged at Home was moved away', async () => {
      await logs('w1');
      await store.moveWorkout('w1', 'gymA');
      await imports();
      expect(await isImported()).toBe(true);
    });
  });

  it('counts everything on the list of Home as put there', async () => {
    await store.put('gyms', { id: 'home', name: 'Home' });
    await workout('w1', 'home');
    await log('w1', 'bench');
    expect(await listed('home')).toEqual([['bench'], []]);
  });
});

describe('availableAt without a gym', () => {
  it('has what is everywhere', async () => {
    await store.put('exercise_gyms', { exercise_id: 'legPress', gym_id: 'gymA', available: 1 });
    expect((await store.availableAt(null)).map(({ id }) => id).sort()).toEqual(['bench', 'hang', 'pushUp']);
  });
});

describe('candidates', () => {
  it('lists every exercise that is not deleted, wherever it is available', async () => {
    await store.put('exercises', {
      id: 'legPress', primary_muscles: '["quadriceps"]', secondary_muscles: '["glutes"]', common: 3,
    });
    await store.put('exercise_gyms', { exercise_id: 'bench', gym_id: 'gymA', available: 0 });
    await store.remove('exercises', 'pushUp');
    const all = await store.candidates();
    expect(all.map((c) => c.id).sort()).toEqual(['bench', 'hang', 'legPress', 'pulldown']);
    expect(all[0]).toEqual(
      { id: 'legPress', name: 'legPress', primary: ['quadriceps'], secondary: ['glutes'], common: 3 });
  });
});

describe('workoutStarts', () => {
  it('lists workouts with a set left, oldest first, and marks imported ones', async () => {
    clock = 3000;
    await workout('late', null, '2026-03-05');
    clock = 2000;
    await workout('early', 'gymA', '2026-03-05');
    clock = 1000;
    await workout('fn-w-2026-03-01', null, '2026-03-01');
    for (const id of ['late', 'early', 'early', 'fn-w-2026-03-01']) await log(id, 'bench');
    expect(await store.workoutStarts()).toEqual([
      { id: 'fn-w-2026-03-01', date: '2026-03-01', started_at: 1000, imported: true },
      { id: 'early', date: '2026-03-05', started_at: 2000, imported: false },
      { id: 'late', date: '2026-03-05', started_at: 3000, imported: false },
    ]);
  });

  it('leaves out empty and deleted workouts', async () => {
    await workout('empty');
    await workout('emptied');
    await store.remove('sets', await log('emptied', 'bench'));
    await workout('deleted');
    await log('deleted', 'bench');
    await store.remove('workouts', 'deleted');
    expect(await store.workoutStarts()).toEqual([]);
  });
});

describe('machinesAt', () => {
  const machine = (id: string, more: Record<string, string | number | null> = {}, ...gyms: string[]) =>
    db.transaction(async (tx) => {
      const inside = newStore(tx);
      await inside.put('machines', { id, exercise_id: 'legPress', ...more });
      for (const gym of gyms) await inside.put('machine_gyms', { machine_id: id, gym_id: gym });
    });
  const listed = async (gymId: string | null) => (await store.machinesAt('legPress', gymId)).map((m) => m.id);

  it('gives what is needed to pick a machine and load it', async () => {
    const given = {
      name: 'Press 1', unit: 'kg', step: 7, step_unit: 'lb', plates: 1, empty_weight: 35, empty_unit: 'lb', note: 'seat 4',
    };
    await machine('m1', given, 'gymA');
    expect(await store.machinesAt('legPress', 'gymA')).toEqual([{ id: 'm1', ...given }]);
  });

  it('lists the machines of that gym, the unnamed one first, then by name and id', async () => {
    await machine('m1', { name: 'Press B' }, 'gymA');
    await machine('m3', { name: 'Press A' }, 'gymA', 'gymB');
    await machine('m2', { name: 'Press A' }, 'gymA');
    await machine('m4', {}, 'gymA');
    await machine('m5', { name: 'Press C' }, 'gymB');
    expect(await listed('gymA')).toEqual(['m4', 'm2', 'm3', 'm1']);
    expect(await listed('gymB')).toEqual(['m3', 'm5']);
  });

  it('lists machines with no gym for null, also when their gym was deleted', async () => {
    await machine('m1');
    await machine('m2', {}, 'gymA');
    await machine('m3', {}, 'gymB');
    await store.remove('machine_gyms', 'mg|m2|gymA');
    expect(await listed(null)).toEqual(['m1', 'm2']);
    await store.remove('gyms', 'gymB');
    expect(await listed(null)).toEqual(['m1', 'm2', 'm3']);
  });

  it('leaves out deleted machines and those of other exercises', async () => {
    await machine('m1', {}, 'gymA');
    await store.remove('machines', 'm1');
    await store.put('machines', { id: 'm2', exercise_id: 'pulldown' });
    await store.put('machine_gyms', { machine_id: 'm2', gym_id: 'gymA' });
    expect(await listed('gymA')).toEqual([]);
    expect(await listed(null)).toEqual([]);
  });
});

describe('done', () => {
  it('lists each exercise once for a day, from the given one on, oldest first', async () => {
    await workout('old', 'gymA', '2026-02-28');
    await workout('later', 'gymA', '2026-03-02');
    await workout('first', 'gymA', '2026-03-01');
    await workout('again', 'gymB', '2026-03-01');
    await log('old', 'bench');
    await log('later', 'bench');
    await log('first', 'bench');
    await log('again', 'bench');
    await hold('first', 30);
    expect(await store.done('2026-03-01')).toEqual([
      { exerciseId: 'bench', date: '2026-03-01' },
      { exerciseId: 'hang', date: '2026-03-01' },
      { exerciseId: 'bench', date: '2026-03-02' },
    ]);
  });

  it('can leave out the workout in progress, but not another one that day', async () => {
    for (const id of ['w1', 'w2']) await log(await workout(id), 'bench');
    await hold('w2', 30);
    expect(await store.done('2026-03-01', 'w2')).toEqual([{ exerciseId: 'bench', date: '2026-03-01' }]);
  });

  it('leaves out deleted sets and workouts', async () => {
    await workout('w1');
    await store.remove('sets', await log('w1', 'bench'));
    await workout('w2');
    await log('w2', 'bench');
    await store.remove('workouts', 'w2');
    expect(await store.done('2026-03-01')).toEqual([]);
  });
});

describe('placesOf', () => {
  it('lists where each exercise was done, once for a place, null without one', async () => {
    await workout('w1', 'gymA', '2026-03-01');
    await workout('w2', 'gymA', '2026-03-02');
    await workout('w3', null, '2026-03-03');
    await workout('w4', 'gymB', '2026-03-04');
    for (const id of ['w1', 'w2', 'w3']) await log(id, 'bench');
    await store.remove('sets', await log('w4', 'bench'));
    await log('w4', 'legPress');
    expect(await store.placesOf()).toEqual(new Map([['bench', new Set([null, 'gymA'])], ['legPress', new Set(['gymB'])]]));
    await store.remove('workouts', 'w4');
    expect([...(await store.placesOf()).keys()]).toEqual(['bench']);
  });
});

describe('mergeMachines', () => {
  beforeEach(async () => {
    await store.put('machines', { id: 'm1', exercise_id: 'legPress' });
    await store.put('machines', { id: 'm2', exercise_id: 'legPress', name: 'Press 2' });
    await store.put('machine_gyms', { machine_id: 'm1', gym_id: 'gymA' });
    await store.put('machine_gyms', { machine_id: 'm1', gym_id: 'gymB' });
    await store.put('machine_gyms', { machine_id: 'm2', gym_id: 'gymB' });
    await workout('w1');
    await log('w1', 'legPress', { machineId: 'm1', weight: 200 });
  });

  const listed = async (gymId: string | null) => (await store.machinesAt('legPress', gymId)).map((m) => m.id);

  it('only points the first machine at the second', async () => {
    const before = [await rows('sets'), await rows('machine_gyms'), (await rows('machines'))[1]];
    clock = 5000;
    await store.mergeMachines('m1', 'm2');
    expect([await rows('sets'), await rows('machine_gyms'), (await rows('machines'))[1]]).toEqual(before);
    expect((await rows('machines'))[0]).toMatchObject({ merged_into: 'm2', deleted: 0, updated_at: 5000 });
  });

  it('gives both the sets of both', async () => {
    await log('w1', 'legPress', { machineId: 'm2', weight: 210 });
    await store.mergeMachines('m1', 'm2');
    await log('w1', 'legPress', { machineId: 'm1', weight: 220 });
    for (const id of ['m1', 'm2']) expect(await weights('legPress', id)).toEqual([[200, 210, 220]]);
  });

  it('lists them once, as the second, at the gyms of both', async () => {
    await store.mergeMachines('m1', 'm2');
    expect(await listed('gymA')).toEqual(['m2']);
    expect(await listed('gymB')).toEqual(['m2']);
    expect(await listed(null)).toEqual([]);
  });

  it('joins a chain, in whatever order it was made', async () => {
    await store.put('machines', { id: 'm3', exercise_id: 'legPress', name: 'Press 3' });
    await log('w1', 'legPress', { machineId: 'm3', weight: 300 });
    await store.mergeMachines('m2', 'm3');
    await store.mergeMachines('m1', 'm2');
    for (const id of ['m1', 'm2', 'm3']) expect(await weights('legPress', id)).toEqual([[200, 300]]);
    expect(await listed('gymA')).toEqual(['m3']);
  });

  it('takes the lowest id of machines merged into each other', async () => {
    await store.put('machines', { id: 'm0', exercise_id: 'legPress' });
    await store.mergeMachines('m0', 'm2');
    await store.mergeMachines('m1', 'm2');
    await store.mergeMachines('m2', 'm1');                // as another phone may have done
    for (const id of ['m0', 'm1', 'm2']) expect(await weights('legPress', id)).toEqual([[200]]);
    expect(await listed('gymA')).toEqual(['m1']);
    expect(await listed('gymB')).toEqual(['m1']);
    expect(await listed(null)).toEqual([]);
  });

  it('hides all of them when the end machine is deleted', async () => {
    await store.mergeMachines('m1', 'm2');
    await store.remove('machines', 'm2');
    for (const id of ['m1', 'm2']) expect(await weights('legPress', id)).toEqual([]);
    expect(await listed('gymA')).toEqual([]);
  });

  it('hides nothing when only a merged machine is deleted', async () => {
    await store.mergeMachines('m1', 'm2');
    await store.remove('machines', 'm1');
    expect(await weights('legPress', 'm2')).toEqual([[200]]);
    expect(await listed('gymA')).toEqual(['m2']);
  });

  it('leaves a machine on its own when the other is missing or of another exercise', async () => {
    await store.put('machines', { id: 'other', exercise_id: 'pulldown' });
    for (const into of ['gone', 'other']) {
      await store.put('machines', { id: 'm1', merged_into: into });
      expect(await weights('legPress', 'm1')).toEqual([[200]]);
      expect(await listed('gymA')).toEqual(['m1']);
    }
  });

  it('refuses to merge a machine into itself', async () => {
    await expect(store.mergeMachines('m1', 'm1')).rejects.toThrow(/itself/);
    expect(await store.get('machines', 'm1')).not.toBeNull();
  });

  it('refuses machines of different exercises', async () => {
    await store.put('machines', { id: 'm3', exercise_id: 'pulldown' });
    await expect(store.mergeMachines('m1', 'm3')).rejects.toThrow(/different exercises/);
  });

  it('refuses a deleted machine', async () => {
    await store.remove('machines', 'm2');
    await expect(store.mergeMachines('m1', 'm2')).rejects.toThrow(/No machine/);
    await expect(store.mergeMachines('m2', 'm1')).rejects.toThrow(/No machine/);
  });

  it('refuses a machine merged into a deleted one, which would hide the sets', async () => {
    await store.put('machines', { id: 'm3', exercise_id: 'legPress' });
    await store.mergeMachines('m2', 'm3');
    await store.remove('machines', 'm3');
    await expect(store.mergeMachines('m1', 'm2')).rejects.toThrow(/No machine m2/);
    expect(await weights('legPress', 'm1')).toEqual([[200]]);
  });

  it('changes nothing when a write fails part way', async () => {
    const before = [await rows('sets'), await rows('machine_gyms'), await rows('machines')];
    const failing = newStore(failingOn('UPDATE "machines"'));
    await expect(failing.mergeMachines('m1', 'm2')).rejects.toThrow('disk full');
    expect([await rows('sets'), await rows('machine_gyms'), await rows('machines')]).toEqual(before);
  });
});

describe('put checks its values', () => {
  const press = { id: 's1', workout_id: 'w1', exercise_id: 'bench', position: 0 };

  it.each<[string, string, Record<string, string | number | null>]>([
    ['a fraction in a whole-number column', 'exercises', { id: 'bench', rest_seconds: 90.5 }],
    ['an unknown unit', 'body_weights', { date: '2026-03-01', value: 70, unit: 'stone' }],
    ['an impossible date', 'workouts', { date: '2026-02-30', started_at: 1 }],
    ['null where a value is needed', 'gyms', { id: 'gymA', name: null }],
    ['a number that is not finite', 'gyms', { id: 'gymA', lat: Infinity }],
    ['an empty id', 'gyms', { id: '', name: 'Gym' }],
    ['a deleted mark that is not 0 or 1', 'gyms', { id: 'gymA', deleted: 2 }],
    ['a setting that is not JSON', 'settings', { id: 'unit', value: 'lb' }],
    ['a negative weight', 'sets', { ...press, reps: 5, weight: -5 }],
    ['help on an exercise that has none', 'sets', { ...press, exercise_id: 'Bench_Dips', reps: 5, weight: -5 }],
    ['help on a hold', 'sets', { ...press, exercise_id: 'Pullups', seconds: 5, weight: -5 }],
    ['negative seconds', 'sets', { ...press, seconds: -5 }],
    ['a body weight of 0', 'body_weights', { date: '2026-03-01', value: 0, unit: 'lb' }],
    ['a step of 0', 'exercises', { id: 'bench', step: 0 }],
    ['no plates setting for an exercise', 'exercises', { id: 'bench', plates: null }],
    ['a plates setting that is not 0 or 1', 'machines', { exercise_id: 'legPress', plates: 2 }],
    ['an empty weight below 0', 'machines', { exercise_id: 'legPress', empty_weight: -1 }],
    ['a place that is not on earth', 'gyms', { id: 'gymA', lat: 91 }],
    ['a time before 1970', 'workouts', { date: '2026-03-01', started_at: -1 }],
    ['more reps at least than at most', 'exercises', { id: 'bench', rep_min: 10, rep_max: 9 }],
    ['a rep_min above the rep_max already there', 'exercises', { id: 'bench', rep_min: 13 }],
    ['a rep_min above the usual rep_max', 'exercises', { id: 'curl', name: 'Curl', kind: 'other', rep_min: 13 }],
    ['a set with neither reps nor seconds', 'sets', press],
    ['a set with both reps and seconds', 'sets', { ...press, reps: 5, seconds: 30 }],
  ])('refuses %s, saving nothing', async (_, table, row) => {
    const before = await rows(table);
    await expect(store.put(table, row)).rejects.toThrow(/Bad (value|row) for/);
    expect(await rows(table)).toEqual(before);
  });

  it('accepts the values at the ends of the ranges', async () => {
    await store.put('sets', { ...press, reps: 0, weight: 0, suggested_reps: 0, logged_at: 0 });
    await store.put('gyms', { id: 'gymA', lat: 90, lon: -180 });
    await store.put('exercises', { id: 'bench', rep_min: 1, rep_max: 1, rest_seconds: 0, bar_weight: 0.5, bar_unit: 'kg' });
    await store.put('machines', { id: 'm1', exercise_id: 'legPress', empty_weight: 0, empty_unit: 'lb', plates: 0 });
    expect(await store.get('exercises', 'bench')).toMatchObject({ rep_min: 1, rep_max: 1 });
  });

  it('takes help on a pull-up as a weight below 0', async () => {
    await store.put('sets', { ...press, exercise_id: 'Pullups', reps: 5, weight: -52.5, unit: 'lb' });
    expect(await store.get('sets', 's1')).toMatchObject({ weight: -52.5 });
  });

  it('has no photo for a machine', async () => {
    await expect(store.put('machines', { exercise_id: 'legPress', photo: 'm1.jpg' })).rejects.toThrow(/Unknown column/);
  });

  it('takes text of up to 2,000 characters', async () => {
    await store.put('machines', { id: 'm', exercise_id: 'e', note: 'é'.repeat(2000) });
    await expect(store.put('machines', { id: 'm', note: 'é'.repeat(2001) })).rejects.toThrow('machines.note');
  });

  it('takes a whole emoji and refuses half of one', async () => {
    await store.put('gyms', { id: 'gymA', name: 'a💪b' });
    await expect(store.put('gyms', { id: 'gymA', name: 'a\ud800b' })).rejects.toThrow('gyms.name');
    await expect(store.put('gyms', { id: 'a\ud800b', name: 'a' })).rejects.toThrow('gyms.id');
  });

  it('names the column and the value it refuses', async () => {
    await expect(store.put('gyms', { id: 'gymA', lat: 'north' })).rejects.toThrow('Bad value for gyms.lat: "north"');
    await expect(store.put('gyms', { id: 'gymA', lat: Infinity })).rejects.toThrow('Bad value for gyms.lat: Infinity');
  });

  it('keeps a set with exactly one of reps and seconds through partial updates', async () => {
    await store.put('sets', { ...press, reps: 5 });
    await store.put('sets', { id: 's1', weight: 50 });
    const before = await rows('sets');
    await expect(store.put('sets', { id: 's1', seconds: 30 })).rejects.toThrow('either reps or seconds');
    await expect(store.put('sets', { id: 's1', reps: null })).rejects.toThrow('either reps or seconds');
    expect(await rows('sets')).toEqual(before);
    await store.put('sets', { id: 's1', reps: null, seconds: 30 });
    expect(await store.get('sets', 's1')).toMatchObject({ reps: null, seconds: 30, weight: 50 });
  });
});

describe('seedLibrary', () => {
  const count = async () => (await rows('exercises')).length;

  it('adds the library with the default settings', async () => {
    const own = await count();
    await store.seedLibrary();
    expect(await count()).toBeGreaterThan(own + 100);
    expect(await store.get('exercises', 'Dead_Hang')).toMatchObject({
      name: 'Dead Hang', kind: 'bodyweight', measure: 'time', everywhere: 1, custom: 0,
      primary_muscles: '["forearms"]', rep_min: 8, rep_max: 12, rest_seconds: 90, step: null, plates: 0,
    });
    expect(await store.get('exercises', 'Leg_Press')).toMatchObject({ kind: 'machine', everywhere: 0, plates: 0 });
    expect(await store.get('exercises', 'EZ-Bar_Curl')).toMatchObject({ plates: 1, bar_weight: 20, bar_unit: 'lb' });
    const trapBar = (await store.get<ExerciseSetup>('exercises', 'Trap_Bar_Deadlift'))!;
    expect(setupFor(trapBar, null, 'lb')).toMatchObject({ plates: true, emptyWeight: 45 });
  });

  it('adds an exercise that is new in the library to a database that is there', async () => {
    await store.seedLibrary();
    await store.put('exercises', { id: 'Leg_Press', name: 'My press' });
    await db.run('DELETE FROM exercises WHERE id = ?', ['Machine_Back_Extension']);
    await store.seedLibrary();
    expect(await store.get('exercises', 'Machine_Back_Extension')).toMatchObject({ name: 'Back Extension Machine', kind: 'machine' });
    expect(await store.get('exercises', 'Leg_Press')).toMatchObject({ name: 'My press' });
  });

  it('dates its rows before any edit, and leaves them to be backed up', async () => {
    await store.seedLibrary();
    const [row] = await db.all('SELECT updated_at, dirty FROM exercises WHERE id = ?', ['Leg_Press']);
    expect(row).toEqual({ updated_at: 0, dirty: 1 });
  });

  it('adds nothing the second time and keeps an edit', async () => {
    await store.seedLibrary();
    const seeded = await count();
    await store.put('exercises', { id: 'Leg_Press', name: 'My press', rest_seconds: 180 });
    await store.seedLibrary();
    expect(await count()).toBe(seeded);
    expect(await store.get('exercises', 'Leg_Press')).toMatchObject({ name: 'My press', rest_seconds: 180 });
  });

  describe('with a corrected exercise', () => {
    const corrected = (revised: number, name = `Leg Press ${revised}`) =>
      library.map((one) => (one.id === 'Leg_Press' ? { ...one, name, secondary_muscles: ['calves'], revised } : one));
    const dated = async () => (await db.all('SELECT name, secondary_muscles, updated_at, dirty FROM exercises WHERE id = ?', ['Leg_Press']))[0];

    it('takes the correction when nobody changed the exercise, and nothing else', async () => {
      await store.seedLibrary();
      await db.run('UPDATE exercises SET dirty = 0');
      const others = async () => (await rows('exercises')).filter(({ id }) => id !== 'Leg_Press');
      const before = await others();
      await store.seedLibrary(corrected(1));
      expect(await dated()).toEqual({ name: 'Leg Press 1', secondary_muscles: '["calves"]', updated_at: 1, dirty: 1 });
      expect(await others()).toEqual(before);
      // Also when versions of the app were skipped, and never back to an older one.
      await store.seedLibrary(corrected(3));
      expect(await dated()).toMatchObject({ name: 'Leg Press 3', updated_at: 3 });
      await store.seedLibrary(corrected(2));
      expect(await dated()).toMatchObject({ name: 'Leg Press 3', updated_at: 3 });
    });

    it('is the same on a new phone', async () => {
      await store.seedLibrary(corrected(2));
      expect(await dated()).toMatchObject({ name: 'Leg Press 2', updated_at: 2 });
    });

    it('leaves one that the owner changed or deleted', async () => {
      await store.seedLibrary();
      await store.put('exercises', { id: 'Leg_Press', note: 'seat 4' });
      const changed = await rows('exercises');
      await store.seedLibrary(corrected(1));
      expect(await rows('exercises')).toEqual(changed);
      await store.remove('exercises', 'Leg_Press');
      const deleted = await rows('exercises');
      await store.seedLibrary(corrected(1));
      expect(await rows('exercises')).toEqual(deleted);
    });
  });

  it('leaves a deleted exercise deleted and untouched', async () => {
    await store.seedLibrary();
    await store.remove('exercises', 'Leg_Press');
    const before = await rows('exercises');
    clock = 5000;
    await store.seedLibrary();
    expect(await rows('exercises')).toEqual(before);
  });
});

describe('workout focus', () => {
  it('is saved, and can be cleared', async () => {
    await workout('w1');
    const focus = async () => (await store.get<{ focus: string | null }>('workouts', 'w1'))!.focus;
    expect(await focus()).toBeNull();
    await store.put('workouts', { id: 'w1', focus: 'push' });
    expect(await focus()).toBe('push');
    await store.put('workouts', { id: 'w1', focus: null });
    expect(await focus()).toBeNull();
  });

  it('an unknown focus is refused', async () => {
    await workout('w1');
    await expect(store.put('workouts', { id: 'w1', focus: 'cardio' })).rejects.toThrow('workouts.focus');
  });
});

describe('hideAt', () => {
  const machinesHere = async (gymId = 'gymA') =>
    (await store.machinesAt('legPress', gymId)).map((machine) => machine.id);

  beforeEach(async () => {
    for (const id of ['m1', 'm2']) {
      await store.put('machines', { id, exercise_id: 'legPress', name: id });
      for (const gym of ['gymA', 'gymB']) await store.put('machine_gyms', { machine_id: id, gym_id: gym });
    }
    for (const gym of ['gymA', 'gymB']) {
      await store.put('exercise_gyms', { exercise_id: 'legPress', gym_id: gym, available: 1 });
    }
  });

  it('hiding one of two machines keeps it', async () => {
    await store.hideAt('legPress', 'm1', 'gymA');
    expect(await machinesHere()).toEqual(['m2']);
    expect(await availableIds('gymA')).toContain('legPress');
    expect(await machinesHere('gymB')).toEqual(['m1', 'm2']);
  });

  it('hiding the last machine hides the exercise', async () => {
    await store.hideAt('legPress', 'm1', 'gymA');
    await store.hideAt('legPress', 'm2', 'gymA');
    expect(await machinesHere()).toEqual([]);
    expect(await availableIds('gymA')).not.toContain('legPress');
    expect(await availableIds('gymB')).toContain('legPress');
  });

  it('removes every link of merged machines at that gym', async () => {
    await store.mergeMachines('m1', 'm2');
    await store.hideAt('legPress', 'm2', 'gymA');
    expect(await machinesHere()).toEqual([]);
    expect(await machinesHere('gymB')).toEqual(['m2']);
    expect(await availableIds('gymA')).not.toContain('legPress');
  });

  it('hides an exercise with no machine at one gym only', async () => {
    await store.hideAt('bench', null, 'gymA');
    expect(await availableIds('gymA')).not.toContain('bench');
    expect(await availableIds('gymB')).toContain('bench');
  });

  it('logging a set undoes a hiding', async () => {
    await workout('w1');
    await store.hideAt('legPress', 'm1', 'gymA');
    await store.hideAt('legPress', 'm2', 'gymA');
    await log('w1', 'legPress', { machineId: 'm1' });
    expect(await machinesHere()).toEqual(['m1']);
    expect(await availableIds('gymA')).toContain('legPress');
  });

  describe('undone', () => {
    const everything = async () => {
      const links = [...await live('machine_gyms'), ...await live('exercise_gyms')];
      return links.map(({ id, available }) => ({ id, available }));
    };

    it.each([['one of two machines', 'm1'], ['the exercise', null]])('gives back %s', async (_, machineId) => {
      const before = await everything();
      clock = 2000;
      const hidden = await store.hideAt('legPress', machineId, 'gymA');
      expect(await everything()).not.toEqual(before);
      await store.undoHide(hidden);
      expect(await everything()).toEqual(before);
    });

    it('gives back the last machine and its exercise', async () => {
      await store.hideAt('legPress', 'm2', 'gymA');
      await store.undoHide(await store.hideAt('legPress', 'm1', 'gymA'));
      expect(await machinesHere()).toEqual(['m1']);
      expect(await availableIds('gymA')).toContain('legPress');
    });

    it('leaves no mark on an exercise that is everywhere', async () => {
      await store.undoHide(await store.hideAt('bench', null, 'gymA'));
      expect(await availableIds('gymA')).toContain('bench');
      expect((await live('exercise_gyms')).map((row) => row.exercise_id)).not.toContain('bench');
    });

    it('keeps an exercise hidden that was hidden before', async () => {
      await store.hideAt('bench', null, 'gymA');
      await store.undoHide(await store.hideAt('bench', null, 'gymA'));
      expect(await availableIds('gymA')).not.toContain('bench');
    });

    it('of a repeated hiding leaves it hidden, as it was before that', async () => {
      await store.hideAt('legPress', 'm1', 'gymA');
      await store.hideAt('legPress', 'm2', 'gymA');
      clock = 2000;
      const again = await store.hideAt('legPress', 'm2', 'gymA');
      await store.undoHide(again);
      expect(await availableIds('gymA')).not.toContain('legPress');
      expect(await machinesHere()).toEqual([]);
    });

    it('comes back at the old gym after a workout moved away', async () => {
      await workout('w1');
      const machineId = 'm1';
      await log('w1', 'legPress', { machineId });
      const hidden = await store.hideAt('legPress', machineId, 'gymA');
      await store.moveWorkout('w1', 'gymB');
      expect(await machinesHere()).toEqual(['m2']);
      await store.undoHide(hidden);
      expect(await machinesHere()).toEqual(['m1', 'm2']);
      expect(await weights('legPress', machineId)).toEqual([[100]]);
    });

    it('does not take back a set logged in between', async () => {
      await workout('w1');
      const hidden = await store.hideAt('pulldown', null, 'gymA');
      await log('w1', 'pulldown');
      await store.undoHide(hidden);
      expect(await availableIds('gymA')).toContain('pulldown');
    });
  });

  it('refuses a machine of another exercise, and hides nothing', async () => {
    await expect(store.hideAt('pulldown', 'm1', 'gymA')).rejects.toThrow(/No machine/);
    expect(await machinesHere()).toEqual(['m1', 'm2']);
    expect(await rows('exercise_gyms')).toHaveLength(2);
  });
});

describe('moveWorkout', () => {
  const machineIds = async () => (await live('sets')).map((set) => set.machine_id);
  const at = async (gymId: string | null, exerciseId = 'legPress') =>
    (await store.machinesAt(exerciseId, gymId)).map(({ id }) => id);
  const named = (id: string, gymId: string) => store.put('machines', { id, exercise_id: 'legPress', name: 'Press 1' })
    .then(() => store.put('machine_gyms', { machine_id: id, gym_id: gymId }));

  beforeEach(() => workout('w'));

  it.each(['gymA', null])('gives one machine at the new gym with every set, from %s', async (gymId) => {
    await store.put('workouts', { id: 'w', gym_id: gymId });
    await log('w', 'legPress');
    clock = 2000;
    await store.moveWorkout('w', 'gymB');
    await log('w', 'legPress');
    const [first, second] = await machineIds();
    expect(second).toBe(first);
    expect(await at('gymB')).toEqual([first]);
    expect(await at('gymA')).toEqual([]);
    expect(await at(null)).toEqual([]);
    expect(await weights('legPress', first as string)).toEqual([[100, 100]]);
    expect(await availableIds('gymA')).not.toContain('legPress');
    expect(await availableIds('gymB')).toContain('legPress');
    expect(await store.get('workouts', 'w')).toMatchObject({ gym_id: 'gymB' });
  });

  it('leaves older history at the old gym alone', async () => {
    await workout('old');
    const old = await machineOf(await log('old', 'legPress', { weight: 80 }));
    clock = 2000;
    await log('w', 'legPress');
    await store.moveWorkout('w', 'gymB');
    expect(await at('gymA')).toEqual([old]);
    expect(await weights('legPress', old)).toEqual([[80]]);
    expect(await availableIds('gymA')).toContain('legPress');
    expect(await weights('legPress', (await at('gymB'))[0])).toEqual([[100]]);
  });

  it('keeps the sets of a named machine on it, and puts it at the new gym', async () => {
    await named('press', 'gymA');
    await log('w', 'legPress', { machineId: 'press' });
    await store.moveWorkout('w', 'gymB');
    expect(await machineIds()).toEqual(['press']);
    expect(await at('gymB')).toEqual(['press']);
    expect(await at('gymA')).toEqual(['press']);              // the owner put it there
  });

  it('takes a named machine out of the old gym when only this workout put it there', async () => {
    await named('press', 'gymB');
    await log('w', 'legPress', { machineId: 'press' });
    await store.moveWorkout('w', 'gymB');
    expect([await at('gymA'), await at('gymB')]).toEqual([[], ['press']]);
    expect(await availableIds('gymA')).not.toContain('legPress');
  });

  it('keeps the sets of a machine that was named during the workout, or merged into a named one', async () => {
    const first = await machineOf(await log('w', 'legPress'));
    await store.put('machines', { id: first, name: 'Press 2' });
    await named('press', 'gymA');
    const second = await machineOf(await log('w', 'legPress'));
    expect(second).not.toBe(first);
    await store.mergeMachines(second, 'press');
    await store.moveWorkout('w', 'gymB');
    expect(await machineIds()).toEqual([first, second]);
    expect((await at('gymB')).sort()).toEqual([first, 'press'].sort());
  });

  it('keeps what another workout at the old gym also used', async () => {
    const machine = await machineOf(await log('w', 'legPress'));
    await workout('other');
    await log('other', 'legPress');
    await store.moveWorkout('w', 'gymB');
    expect(await at('gymA')).toEqual([machine]);
    expect(await availableIds('gymA')).toContain('legPress');
  });

  it('keeps a machine the owner wrote a note on, and one another was merged into', async () => {
    const machine = await machineOf(await log('w', 'legPress'));
    await store.put('machines', { id: machine, note: 'Seat 4' });
    const cable = await machineOf(await log('w', 'pulldown'));
    await store.put('machines', { id: 'other', exercise_id: 'pulldown' });
    await store.mergeMachines('other', cable);
    await store.moveWorkout('w', 'gymB');
    expect(await at('gymA')).toEqual([machine]);
    expect(await at('gymA', 'pulldown')).toEqual([cable]);
  });

  it('hides an exercise again that was hidden at the old gym', async () => {
    await store.hideAt('bench', null, 'gymA');
    await log('w', 'bench');
    expect(await availableIds('gymA')).toContain('bench');
    await store.moveWorkout('w', 'gymB');
    expect(await availableIds('gymA')).not.toContain('bench');
  });

  it.each(['legPress', 'bench'])('hides %s again when it was hidden after older sets', async (exerciseId) => {
    await workout('old');
    const old = await machineOf(await log('old', exerciseId));
    clock = 2000;
    await store.hideAt(exerciseId, old, 'gymA');
    clock = 3000;
    await log('w', exerciseId);
    expect(await availableIds('gymA')).toContain(exerciseId);
    await store.moveWorkout('w', 'gymB');
    expect(await availableIds('gymA')).not.toContain(exerciseId);
    expect(await at('gymA', exerciseId)).toEqual([]);
    expect(await weights(exerciseId, old)).toContainEqual([100]);
  });

  it('hides an exercise again whose machine stayed at the old gym', async () => {
    await workout('old');
    await log('old', 'legPress');
    clock = 2000;
    await store.hideAt('legPress', null, 'gymA');
    clock = 3000;
    await log('w', 'legPress');
    expect(await availableIds('gymA')).toContain('legPress');
    await store.moveWorkout('w', 'gymB');
    expect(await availableIds('gymA')).not.toContain('legPress');
  });

  it('does not hide it again when the owner ticked another machine for it there since', async () => {
    await store.hideAt('legPress', null, 'gymA');
    clock = 2000;
    await log('w', 'legPress');
    clock = 3000;
    await named('press', 'gymA');
    await store.moveWorkout('w', 'gymB');
    expect(await availableIds('gymA')).toContain('legPress');
    expect(await at('gymA')).toEqual(['press']);
  });

  it.each([['bench', false], ['legPress', false], ['legPress', true]])('keeps %s hidden that was hidden after it was logged, there and back', async (exerciseId, isNamed) => {
    if (isNamed) await named('press', 'gymA');
    await log('w', exerciseId, isNamed ? { machineId: 'press' } : {});
    clock = 2000;
    await store.hideAt(exerciseId, isNamed ? 'press' : null, 'gymA');
    for (const gymId of ['home', 'gymA', 'gymB', 'home', 'gymA']) {
      clock += 1000;
      await store.moveWorkout('w', gymId);
      expect((await availableIds(gymId)).includes(exerciseId), gymId).toBe(gymId !== 'gymA');
    }
    if (isNamed) expect(await at('gymA')).toEqual([]);
    // Logging it brings it back, and then it stays.
    clock += 1000;
    await log('w', exerciseId, isNamed ? { machineId: 'press' } : {});
    for (const gymId of ['home', 'gymA']) await store.moveWorkout('w', gymId);
    expect(await availableIds('gymA')).toContain(exerciseId);
  });

  it.each([['bench', false], ['legPress', true]])('and after a restore of an export too: %s', async (exerciseId, isNamed) => {
    const sets = isNamed ? { machineId: 'press' } : {};
    if (isNamed) await named('press', 'gymA');
    await log('w', exerciseId, sets);
    clock = 2000;
    await store.hideAt(exerciseId, isNamed ? 'press' : null, 'gymA');
    clock = 3000;
    await store.moveWorkout('w', 'gymB');
    clock = 4000;
    await log('w', exerciseId, sets);
    clock = 5000;
    await store.moveWorkout('w', 'gymA');
    expect(await availableIds('gymA')).not.toContain(exerciseId);
    const other = openNodeDb();
    await migrate(other);
    await importJson(other, await exportJson(db));
    const restored = createStore(other, { now: () => 6000, newId: () => 'new' });
    expect((await restored.availableAt('gymA')).map(({ id }) => id)).not.toContain(exerciseId);
  });

  it('shows it there again when the owner ticked it while the workout was away', async () => {
    await log('w', 'bench');
    clock = 2000;
    await store.hideAt('bench', null, 'gymA');
    await store.moveWorkout('w', 'gymB');
    await store.put('exercise_gyms', { exercise_id: 'bench', gym_id: 'gymA', available: 1 });
    await store.moveWorkout('w', 'gymA');
    expect(await availableIds('gymA')).toContain('bench');
  });

  it('keeps an exercise that another workout used after it was hidden', async () => {
    await store.hideAt('bench', null, 'gymA');
    clock = 2000;
    await log('w', 'bench');
    await workout('other');
    await log('other', 'bench');
    await store.moveWorkout('w', 'gymB');
    expect(await availableIds('gymA')).toContain('bench');
  });

  it('moves a deleted set too, so that it can be brought back', async () => {
    const id = await log('w', 'legPress');
    await store.remove('sets', id);
    await store.moveWorkout('w', 'gymB');
    expect(await live('sets')).toEqual([]);
    await store.put('sets', { id });
    expect(await at('gymB')).toEqual([await machineOf(id)]);
    expect(await weights('legPress', await machineOf(id))).toEqual([[100]]);
    expect(await at('gymA')).toEqual([]);
  });

  it('can go there and back any number of times', async () => {
    await log('w', 'legPress');
    for (const gymId of ['gymB', 'gymA', 'gymB', 'gymA', 'gymB']) {
      clock += 1000;
      await store.moveWorkout('w', gymId);
      const other = gymId === 'gymA' ? 'gymB' : 'gymA';
      expect(await at(gymId)).toEqual(await machineIds());
      expect([await at(other), await at(null)]).toEqual([[], []]);
      expect(await availableIds(other)).not.toContain('legPress');
    }
    expect((await live('machines')).filter(({ exercise_id }) => exercise_id === 'legPress')).toHaveLength(1);
  });

  it('changes nothing when it is already there', async () => {
    await log('w', 'legPress');
    const before = [await rows('sets'), await rows('machines'), await rows('workouts')];
    await store.moveWorkout('w', 'gymA');
    expect([await rows('sets'), await rows('machines'), await rows('workouts')]).toEqual(before);
  });

  it('moves everything or nothing', async () => {
    await log('w', 'legPress');
    const before = [await rows('sets'), await rows('machines'), await rows('workouts'), await rows('exercise_gyms')];
    await expect(newStore(failingOn('UPDATE "sets"')).moveWorkout('w', 'gymB')).rejects.toThrow('disk full');
    expect([await rows('sets'), await rows('machines'), await rows('workouts'), await rows('exercise_gyms')]).toEqual(before);
  });
});

describe('setsOf', () => {
  it('lists the sets of one workout in the order logged, without deleted ones', async () => {
    await workout('w1');
    await workout('w2');
    const first = await log('w1', 'bench', { weight: 45, unit: 'kg', reps: 8 });
    await log('w2', 'bench');
    await store.remove('sets', await log('w1', 'bench'));
    const last = await hold('w1', 30);
    expect(await store.setsOf('w1')).toEqual([
      { id: first, exercise_id: 'bench', machine_id: null, weight: 45, unit: 'kg', reps: 8, seconds: null, logged_at: clock },
      { id: last, exercise_id: 'hang', machine_id: null, weight: 0, unit: 'lb', reps: null, seconds: 30, logged_at: clock },
    ]);
  });
});

describe('wasLeftOpen', () => {
  const HOUR = 3_600_000;

  it('is true for one that ended at its last set', async () => {
    await workout('w');
    await log('w', 'bench');
    expect(await store.wasLeftOpen('w')).toBe(false);
    await store.put('workouts', { id: 'w', ended_at: clock });
    expect(await store.wasLeftOpen('w')).toBe(true);
  });

  it('is true for an empty one removed after 2 hours', async () => {
    await workout('w');
    clock += 2 * HOUR;
    await store.remove('workouts', 'w');
    expect(await store.wasLeftOpen('w')).toBe(true);
  });

  it('is false for one that was ended or removed by hand, or never was', async () => {
    await workout('w');
    await log('w', 'bench');
    await store.put('workouts', { id: 'w', ended_at: clock + 1 });
    await workout('empty');
    clock += HOUR;
    await store.remove('workouts', 'empty');
    for (const id of ['w', 'empty', 'none']) expect(await store.wasLeftOpen(id)).toBe(false);
    clock += 2 * HOUR;
    await store.remove('workouts', 'w');
    expect(await store.wasLeftOpen('w')).toBe(false);
  });
});

describe('usualMachine', () => {
  const usual = async (gymId = 'gymA') => (await store.usualMachine('legPress', gymId))?.id;
  const add = async (id: string, ...gymIds: string[]) => {
    await store.put('machines', { id, exercise_id: 'legPress', name: id });
    for (const gymId of gymIds) await store.put('machine_gyms', { machine_id: id, gym_id: gymId });
  };

  it('is the only one at the gym, also when never used', async () => {
    expect(await usual()).toBeUndefined();
    await add('m1', 'gymA');
    await add('m2', 'gymB');
    expect(await usual()).toBe('m1');
  });

  it('is the one used last of several, and none while none was used', async () => {
    for (const id of ['m1', 'm2', 'm3']) await add(id, 'gymA');
    expect(await usual()).toBeUndefined();
    await workout('new', 'gymA', '2026-03-05');
    await workout('old', 'gymA', '2026-03-01');
    await log('new', 'legPress', { machineId: 'm1' });
    await log('new', 'legPress', { machineId: 'm2' });
    clock = 2000;
    await log('old', 'legPress', { machineId: 'm3' });
    expect(await usual()).toBe('m2');
    await store.hideAt('legPress', 'm2', 'gymA');
    expect(await usual()).toBe('m1');
  });

  it('counts a merged machine as the one it was merged into', async () => {
    for (const id of ['m1', 'm2', 'm3']) await add(id, 'gymA');
    await workout('w1');
    await log('w1', 'legPress', { machineId: 'm1' });
    await store.mergeMachines('m1', 'm3');
    expect(await usual()).toBe('m3');
  });
});

describe('machineNames', () => {
  it('gives the name and gyms of each machine, with merged ones as one', async () => {
    for (const id of ['m1', 'm2', 'm3']) await store.put('machines', { id, exercise_id: 'legPress', name: `Press ${id}` });
    await store.put('machine_gyms', { machine_id: 'm1', gym_id: 'gymB' });
    await store.put('machine_gyms', { machine_id: 'm2', gym_id: 'gymA' });
    await store.mergeMachines('m1', 'm2');
    await store.remove('machines', 'm3');
    const names = await store.machineNames();
    const merged = { id: 'm2', name: 'Press m2', gyms: ['Gym A', 'Gym B'], deleted: false };
    expect(names.get('m1')).toEqual(merged);
    expect(names.get('m2')).toEqual(merged);
    expect(names.get('m3')).toEqual({ id: 'm3', name: 'Press m3', gyms: [], deleted: true });
    await store.remove('gyms', 'gymA');
    expect((await store.machineNames()).get('m1')?.gyms).toEqual(['Gym B']);
  });
});

describe('setsWith', () => {
  it('lists every set with its date, oldest first, in the unit asked', async () => {
    await workout('late', 'gymA', '2026-03-05');
    await workout('early', 'gymB', '2026-03-01');
    await log('late', 'bench', { weight: 110, reps: 5 });
    await log('early', 'bench', { weight: 45, unit: 'kg', reps: 8 });
    await log('early', 'bench', { weight: 100, reps: 3 });
    expect(await store.setsWith({ exerciseId: 'bench', machineId: null }, 'lb')).toEqual([
      { weight: expect.closeTo(99.2, 1), reps: 8, date: '2026-03-01' },
      { weight: 100, reps: 3, date: '2026-03-01' },
      { weight: 110, reps: 5, date: '2026-03-05' },
    ]);
  });

  it('includes the sets of merged machines and no others', async () => {
    await workout('w1');
    for (const id of ['m1', 'm2', 'm3']) await store.put('machines', { id, exercise_id: 'legPress', name: id });
    await log('w1', 'legPress', { machineId: 'm1', weight: 200 });
    await log('w1', 'legPress', { machineId: 'm2', weight: 210 });
    await log('w1', 'legPress', { machineId: 'm3', weight: 300 });
    await store.mergeMachines('m1', 'm2');
    const found = await store.setsWith({ exerciseId: 'legPress', machineId: 'm1' }, 'lb');
    expect(found.map((set) => set.weight)).toEqual([200, 210]);
  });

  it('leaves out holds', async () => {
    await workout('w1');
    await hold('w1', 30);
    expect(await store.setsWith({ exerciseId: 'hang', machineId: null }, 'lb')).toEqual([]);
  });
});

it('listDeleted gives only deleted rows', async () => {
  await store.put('machines', { id: 'm1', exercise_id: 'legPress' });
  await store.put('machines', { id: 'm2', exercise_id: 'legPress' });
  await store.remove('machines', 'm1');
  expect((await store.listDeleted<{ id: string }>('machines')).map(({ id }) => id)).toEqual(['m1']);
  await expect(store.listDeleted('nothing')).rejects.toThrow('Unknown table');
});
