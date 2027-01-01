import { beforeEach, describe, expect, it } from 'vitest';
import { reviveUsed } from '../data/revive';
import { exportJson, importJson } from '../data/transfer';
import { readExercise } from './exercise';
import { readGym } from './gymList';
import { addGym } from './gyms';
import { startWorkout } from './home';
import { placesText, readPlaces, switchPlace } from './places';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { readWorkout } from './workout';

const NOW = at('2026-03-05 18:00');
let test: TestStore;
let a: string;
let b: string;

const machine = (id: string, name: string | null, more = {}) => test.store.put('machines', { id, exercise_id: 'press', name, ...more });
const of = (machineId: string | null, exerciseId = 'press', gymId: string | null = a) => ({ exerciseId, machineId, gymId });
const names = async (which: ReturnType<typeof of>) => (await readPlaces(test.store, which)).all.filter(({ on }) => on).map(({ name }) => name);
const turn = (which: ReturnType<typeof of>, gymId: string, on: boolean, { store } = test) => switchPlace(store, which, gymId, on);

beforeEach(async () => {
  test = await openTestStore(NOW);
  await test.store.put('exercises', { id: 'press', name: 'Press', kind: 'machine', primary_muscles: '["chest"]' });
  b = await addGym(test.store, 'Gym B', NOW);
  a = await addGym(test.store, 'Gym A', NOW);
});

describe('the switches', () => {
  it('of a barbell exercise are on at every gym, and off at Home', async () => {
    expect((await readPlaces(test.store, of(null, 'bench'))).all.map(({ name, on }) => [name, on])).toEqual([['Gym B', true], ['Gym A', true], ['Home', false]]);
    await turn(of(null, 'bench'), b, false);
    await turn(of(null, 'bench'), 'home', true);
    expect(await names(of(null, 'bench'))).toEqual(['Gym A', 'Home']);
    expect((await test.store.availableAt(b)).map(({ id }) => id)).toEqual([]);
    await turn(of(null, 'bench'), b, true);
    expect(placesText(await readPlaces(test.store, of(null, 'bench')))).toBe('All');
  });

  it('of a machine are about that machine, and its history stays', async () => {
    await machine('red', 'Red');
    await turn(of('red'), a, true);
    await turn(of('red'), b, true);
    expect(await names(of('red'))).toEqual(['Gym B', 'Gym A']);
    const workoutId = await startWorkout(test.store, NOW, ZONE);
    await test.store.logSet({ workoutId, exerciseId: 'press', machineId: 'red', weight: 50, unit: 'lb', reps: 8, seconds: null, suggestedReps: null });
    await turn(of('red'), b, false);
    expect(await names(of('red'))).toEqual(['Gym A']);
    expect(await test.store.history({ exerciseId: 'press', machineId: 'red' }, 'lb')).toHaveLength(1);
    await turn(of('red'), b, true);
    // A second time changes nothing.
    const rows = await test.db.all('SELECT * FROM machine_gyms');
    await turn(of('red'), b, true);
    expect(await test.db.all('SELECT * FROM machine_gyms')).toEqual(rows);
  });

  it('leave another machine for the same exercise, and the list tells them apart', async () => {
    await machine('red', 'Press');
    await machine('blue', 'Press');
    await turn(of('red'), a, true);
    await turn(of('blue'), b, true);
    await turn(of('red'), b, true);
    expect((await test.store.machinesAt('press', b)).map(({ id }) => id)).toEqual(['blue', 'red']);
    const { yours } = (await readGym(test.store, b, { text: '', group: null }))!;
    expect(yours.map(({ on, apart }) => [on, apart !== null])).toEqual([[true, true], [true, true]]);
    await turn(of('red'), b, false);
    expect(await names(of('blue'))).toEqual(['Gym B']);
  });

  it('at the gym of the workout leave its sets, and can be undone', async () => {
    await machine('red', 'Red');
    await turn(of('red'), a, true);
    const workoutId = await startWorkout(test.store, NOW, ZONE);
    await test.store.logSet({ workoutId, exerciseId: 'press', machineId: 'red', weight: 50, unit: 'lb', reps: 8, seconds: null, suggestedReps: null });
    const { hidden } = await turn(of('red'), a, false);
    expect(await names(of('red'))).toEqual([]);
    expect((await readWorkout(test.store, workoutId, NOW, ZONE))?.done).toHaveLength(1);
    expect((await readExercise(test.store, { ...of('red'), workoutId }, NOW, ZONE))?.today).toHaveLength(1);
    await test.store.undoHide(hidden);
    expect(await names(of('red'))).toEqual(['Gym A']);
    expect((await turn(of('red'), b, false)).hidden).toEqual([]);
  });

  it('of a machine that is not added yet: here is the exercise, and another gym adds it', async () => {
    expect(await names(of(null))).toEqual([]);
    expect(await turn(of(null), a, true)).toEqual({ machineId: null, hidden: [] });
    expect(await names(of(null))).toEqual(['Gym A']);
    const { machineId } = await turn(of(null), b, true);
    expect(await names(of(machineId))).toEqual(['Gym B', 'Gym A']);
  });

  it('are not there without a gym', async () => {
    for (const id of [a, b]) await test.store.remove('gyms', id);
    expect((await readPlaces(test.store, of(null, 'bench', null))).all).toEqual([]);
    await expect(turn(of(null, 'bench', null), a, true)).rejects.toThrow('deleted');
  });
});

describe('an imported machine', () => {
  const isAnywhere = async () => (await readPlaces(test.store, of('fn-m-1'))).isAnywhere;
  beforeEach(async () => {
    await machine('fn-m-1', null, { model: 'Old Press' });
    await test.store.put('workouts', { id: 'fn-w-1', date: '2026-02-01', started_at: 1, ended_at: 2 });
    await test.store.put('sets', { id: 'fn-set-1', workout_id: 'fn-w-1', exercise_id: 'press', machine_id: 'fn-m-1', position: 0, weight: 50, unit: 'lb', reps: 8, logged_at: 1 });
  });
  const offered = async (gymId: string) => {
    await test.store.put('workouts', { id: 'now', gym_id: gymId, date: '2026-03-05', started_at: NOW });
    return (await readWorkout(test.store, 'now', NOW, ZONE))?.next.some(({ exerciseId }) => exerciseId === 'press');
  };

  it('at no gym can be suggested at every one, and still is elsewhere after one is switched on', async () => {
    expect(await names(of('fn-m-1'))).toEqual([]);
    expect(await isAnywhere()).toBe(true);
    expect([await offered(a), await offered(b)]).toEqual([true, true]);
    await turn(of('fn-m-1'), a, true);
    expect(await isAnywhere()).toBe(false);
    expect([await offered(a), await offered(b)]).toEqual([true, true]);
    await turn(of('fn-m-1'), a, false);
    // It was taken out of one.
    expect(await isAnywhere()).toBe(false);
    expect([await offered(a), await offered(b)]).toEqual([false, true]);
  });

  it('is what the switches are about before there is a machine here, and then the one to go on with', async () => {
    expect(await readPlaces(test.store, of(null))).toMatchObject({ isAnywhere: true });
    expect(await turn(of(null), b, true)).toEqual({ machineId: 'fn-m-1', hidden: [] });
    expect(await names(of('fn-m-1'))).toEqual(['Gym B']);
    const workoutId = await startWorkout(test.store, NOW, ZONE);
    expect((await readExercise(test.store, { ...of('fn-m-1'), workoutId }, NOW, ZONE))?.same).toMatchObject({ gym: 'Gym B' });
  });

  it('that is one of several is not chosen by itself', async () => {
    await machine('fn-m-2', null, { model: 'Older Press' });
    expect(await readPlaces(test.store, of(null))).toMatchObject({ isAnywhere: true });
    expect(await turn(of(null), a, true)).toEqual({ machineId: null, hidden: [] });
    expect(await names(of(null))).toEqual(['Gym A']);
    expect((await test.store.machinesAt('press', null)).map(({ id }) => id)).toEqual(['fn-m-1', 'fn-m-2']);
  });

  it('that version 4 put on the list of Home is on there, and can be switched off', async () => {
    await test.db.run("INSERT INTO exercise_gyms (id, updated_at, exercise_id, gym_id, available) VALUES ('eg|press|home', 0, 'press', 'home', 1)");
    expect([await names(of('fn-m-1')), await isAnywhere()]).toEqual([['Home'], false]);
    await turn(of('fn-m-1'), 'home', false);
    expect([await names(of('fn-m-1')), await isAnywhere()]).toEqual([[], true]);
  });
});

describe('two phones', () => {
  /** The same rows on another phone. */
  async function copy(): Promise<TestStore> {
    const other = await openTestStore(NOW);
    await importJson(other.db, await exportJson(test.db));
    return other;
  }
  const exchange = async (one: TestStore, other: TestStore) => {
    const [first, second] = [await exportJson(one.db), await exportJson(other.db)];
    await importJson(one.db, second);
    await importJson(other.db, first);
    for (const { db } of [one, other]) await reviveUsed(db);
  };

  it.each([['after', 60_000, true], ['before', -60_000, false]])('with a set logged %s it was switched off on the other', async (_, later, isOn) => {
    await machine('red', 'Red');
    await turn(of('red'), a, true);
    const other = await copy();
    test.clock.now = NOW + 120_000;
    other.clock.now = test.clock.now + later;
    await turn(of('red'), a, false);
    await other.store.put('workouts', { id: 'w', gym_id: a, date: '2026-03-05', started_at: NOW });
    await other.store.logSet({ workoutId: 'w', exerciseId: 'press', machineId: 'red', weight: 50, unit: 'lb', reps: 8, seconds: null, suggestedReps: null });
    await exchange(test, other);
    for (const { store } of [test, other]) {
      expect((await readPlaces(store, of('red'))).all.find(({ id }) => id === a)?.on).toBe(isOn);
      expect(await store.history({ exerciseId: 'press', machineId: 'red' }, 'lb')).toHaveLength(1);
    }
  });

  it('with one switching on and the other logging at the same gym, both stay', async () => {
    await machine('red', 'Red');
    const other = await copy();
    await turn(of('red'), b, true);
    await other.store.put('workouts', { id: 'w', gym_id: b, date: '2026-03-05', started_at: NOW });
    await other.store.logSet({ workoutId: 'w', exerciseId: 'press', machineId: null, weight: 50, unit: 'lb', reps: 8, seconds: null, suggestedReps: null });
    await exchange(test, other);
    for (const { store } of [test, other]) expect(await store.machinesAt('press', b)).toHaveLength(2);
  });
});
