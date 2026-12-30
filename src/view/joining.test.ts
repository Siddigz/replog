import { beforeEach, describe, expect, it } from 'vitest';
import { saveExerciseSettings } from './exerciseSettings';
import { readGym } from './gymList';
import { addGym, deleteGym } from './gyms';
import { attachOld, bringBack, deleteMachine, deletedMachines, joinMachines, joinable, undoJoin } from './joining';
import type { Joined } from './joining';
import { at, openTestStore } from './testStore';
import type { TestStore } from './testStore';

const NOW = at('2026-03-05 18:00');

let test: TestStore;
let gymA: string;
let gymB: string;

async function machine(id: string, name: string | null, gymId: string | null, more = {}): Promise<void> {
  await test.store.put('machines', { id, exercise_id: 'press', name, ...more });
  if (gymId === null) return;
  await test.store.put('machine_gyms', { machine_id: id, gym_id: gymId });
  await test.store.put('exercise_gyms', { exercise_id: 'press', gym_id: gymId, available: 1 });
}
async function sets(machineId: string, weights: number[]): Promise<string[]> {
  const workoutId = await test.store.put('workouts', { date: '2026-03-02', started_at: NOW, ended_at: NOW });
  const ids: string[] = [];
  for (const [position, weight] of weights.entries()) {
    ids.push(await test.store.put('sets', {
      workout_id: workoutId, exercise_id: 'press', machine_id: machineId, position, weight, unit: 'lb', reps: 10, logged_at: NOW,
    }));
  }
  return ids;
}
const weights = async () => (await test.db.all<{ weight: number }>('SELECT weight FROM sets ORDER BY rowid')).map(({ weight }) => weight);
const history = async (machineId: string) => (await test.store.history({ exerciseId: 'press', machineId }, 'lb'))
  .flatMap((session) => session.sets.map(({ weight }) => weight)).sort((a, b) => a - b);
const row = (id: string) => test.store.get<Record<string, unknown>>('machines', id);
const join = (machineId: string, otherId: string, earlierIncluded?: boolean) =>
  joinMachines(test.store, { machineId, otherId, earlierIncluded });
const joined = async (...of: Parameters<typeof join>): Promise<Joined> => {
  const result = await join(...of);
  if ('asks' in result) throw new Error('It asks');
  return result;
};
const yours = async (gymId: string) => (await readGym(test.store, gymId, { text: '', group: null }))!.yours
  .map(({ machineId, on }) => [machineId, on]);

beforeEach(async () => {
  test = await openTestStore(NOW);
  for (const id of ['press', 'fly']) {
    await test.store.put('exercises', { id, name: id, kind: 'machine', everywhere: 0, primary_muscles: '["chest"]' });
  }
  gymA = await addGym(test.store, 'Gym A', NOW);
  gymB = await addGym(test.store, 'Gym B', NOW);
});

describe('joining', () => {
  beforeEach(async () => {
    await machine('a', 'First', gymA, { note: 'Seat 4', step: 10, step_unit: 'lb' });
    await machine('b', 'Second', gymB, { step: 2.5, step_unit: 'lb' });
  });

  it('makes one of two, known by the one that was chosen', async () => {
    await sets('a', [90]);
    await sets('b', [100]);
    expect(await joined('a', 'b')).toMatchObject({ machineId: 'b', name: 'Second' });
    expect(await history('b')).toEqual([90, 100]);
    // What the chosen one did not have, it gets.
    expect(await row('b')).toMatchObject({ name: 'Second', note: 'Seat 4', step: 2.5 });
    expect(await yours(gymA)).toEqual([['b', true]]);
    expect(await yours(gymB)).toEqual([['b', true]]);
  });

  it('can be undone, also twice', async () => {
    await sets('a', [90]);
    const result = await joined('a', 'b');
    await undoJoin(test.store, result);
    await undoJoin(test.store, result);
    expect(await history('a')).toEqual([90]);
    expect(await history('b')).toEqual([]);
    expect(await row('b')).toMatchObject({ note: null, step: 2.5, merged_into: null });
    expect(await yours(gymA)).toEqual([['a', true], ['b', false]]);
  });

  it('Undo leaves what was changed after joining', async () => {
    await machine('c', 'Third', gymB);
    const result = await joined('a', 'c');
    expect(await row('c')).toMatchObject({ note: 'Seat 4', step: 10 });
    await test.store.put('machines', { id: 'c', name: 'New Name', note: 'Seat 5' });
    await undoJoin(test.store, result);
    expect(await row('c')).toMatchObject({ name: 'New Name', note: 'Seat 5', step: null, step_unit: null });
  });

  it('is refused with itself and across types', async () => {
    await expect(join('a', 'a')).rejects.toThrow('itself');
    await test.store.put('machines', { id: 'f', exercise_id: 'fly', name: 'Fly' });
    await expect(join('a', 'f')).rejects.toThrow('different');
    await test.store.remove('machines', 'b');
    await expect(join('a', 'b')).rejects.toThrow('deleted');
    expect(await row('a')).toMatchObject({ merged_into: null });
  });

  it('a double tap joins once, and either way round', async () => {
    const [first, second, back] = await Promise.all([joined('a', 'b'), joined('a', 'b'), joined('b', 'a')]);
    expect([first.machineId, second.machineId, back.machineId]).toEqual(['b', 'b', 'b']);
    expect(second.undo).toBeNull();
    expect(await row('b')).toMatchObject({ merged_into: null });
  });

  it('goes by the ones that they count as', async () => {
    await machine('c', 'Third', gymB);
    await joined('a', 'b');
    await joined('a', 'c');
    expect(await row('b')).toMatchObject({ merged_into: 'c' });
  });

  it('lists the others of its type, those of the same name first', async () => {
    await machine('c', 'first', null);
    await machine('fn-m-1', 'Old', null);
    await machine('d', 'Gone', gymB);
    await test.store.remove('machines', 'd');
    await sets('b', [90]);
    expect(await joinable(test.store, 'a')).toEqual([
      { id: 'c', name: 'first', detail: null },
      { id: 'fn-m-1', name: 'Old', detail: 'From FitNotes' },
      { id: 'b', name: 'Second', detail: 'At Gym B, last time 90 lb, 10 reps' },
    ]);
  });
});

describe('joining when only one has a weight with no plates on', () => {
  beforeEach(async () => {
    await machine('a', 'First', gymA, { plates: 1, empty_weight: 20, empty_unit: 'lb' });
    await machine('b', 'Second', gymB);
    await sets('a', [110]);
    await sets('b', [90, 95]);
  });

  it.each([['a', 'b'], ['b', 'a']])('%s with %s asks about the sets of the other only', async (from, into) => {
    expect(await join(from, into)).toEqual({ asks: { name: 'Second', weight: 20, unit: 'lb' } });
    expect(await row(from)).toMatchObject({ merged_into: null });

    const no = await joined(from, into, false);
    expect(no.undo!.added!.sets).toHaveLength(2);
    expect(await history(into)).toEqual([110, 110, 115]);
    expect(await row(into)).toMatchObject({ empty_weight: 20, empty_unit: 'lb' });
    await undoJoin(test.store, no);
    expect(await weights()).toEqual([110, 90, 95]);
    expect(await row('b')).toMatchObject({ empty_weight: null, merged_into: null });
    expect(await row('a')).toMatchObject({ empty_weight: 20, merged_into: null });

    await joined(from, into, true);
    expect(await weights()).toEqual([110, 90, 95]);
    expect(await row(into)).toMatchObject({ empty_weight: 20 });
  });

  it('a double tap on No adds it once', async () => {
    await Promise.all([join('a', 'b', false), join('a', 'b', false)]);
    expect(await weights()).toEqual([110, 110, 115]);
  });

  it('does not ask without such sets, nor when both have one', async () => {
    await machine('c', 'Third', gymB);
    expect(await join('a', 'c')).toMatchObject({ machineId: 'c' });
    expect(await row('c')).toMatchObject({ empty_weight: 20, plates: 1 });
    await test.store.put('machines', { id: 'b', empty_weight: 25, empty_unit: 'lb' });
    expect(await join('b', 'c')).toMatchObject({ machineId: 'c' });
    expect(await row('c')).toMatchObject({ empty_weight: 20 });
  });

  it('Undo leaves a set that was changed since, which does not get it a second time', async () => {
    const no = await joined('a', 'b', false);
    const { id } = no.undo!.added!.sets[0];
    await test.store.put('sets', { id, weight: 120 });
    await undoJoin(test.store, no);
    expect(await weights()).toEqual([110, 120, 95]);
    await joined('a', 'b', false);
    expect(await weights()).toEqual([110, 120, 115]);
  });

  it.each([[true, 'Yes'], [false, 'No']])('a set logged before Undo includes it, and does not get it again: %s', async (included) => {
    const result = await joined('a', 'b', included);
    await sets('b', [115]);
    const [gone] = await sets('b', [120]);
    await test.store.remove('sets', gone);
    await undoJoin(test.store, result);
    expect(await history('b')).toEqual([90, 95, 115]);
    await joined('a', 'b', false);
    await test.store.put('sets', { id: gone });
    expect(await history('b')).toEqual([110, 110, 115, 115, 120]);
  });

  it('nor when the one that lacked it had no sets before', async () => {
    await machine('c', 'Third', gymB);
    const result = await joined('a', 'c');
    await sets('c', [115]);
    await undoJoin(test.store, result);
    // There is nothing to ask about.
    expect(await join('a', 'c')).toMatchObject({ machineId: 'c' });
    expect(await history('c')).toEqual([110, 115]);
  });

  it('nor one that was logged after attaching', async () => {
    await machine('fn-m-1', 'Old', null);
    await sets('fn-m-1', [70]);
    await machine('um|press|x', null, gymA, { empty_weight: 20, empty_unit: 'lb' });
    const [setId] = await sets('um|press|x', [100]);
    const attach = async () => await attachOld(test.store, { setId, oldId: 'fn-m-1', earlierIncluded: false }) as Joined;
    const result = await attach();
    await sets('fn-m-1', [105]);
    await undoJoin(test.store, result);
    expect(await history('fn-m-1')).toEqual([70, 105]);
    await attach();
    expect(await history('fn-m-1')).toEqual([90, 100, 105]);
  });

  it('Undo keeps a weight that was entered after joining, and the sets go with it', async () => {
    const result = await joined('a', 'b', false);
    await test.store.put('machines', { id: 'b', empty_weight: 25 });
    await undoJoin(test.store, result);
    expect(await row('b')).toMatchObject({ empty_weight: 25, merged_into: null });
    expect(await history('b')).toEqual([110, 115]);
  });

  it('attaching one from FitNotes asks about its sets, and is undone whole', async () => {
    await machine('fn-m-1', 'Old', null);
    await sets('fn-m-1', [70]);
    await machine('um|press|x', null, gymA, { empty_weight: 20, empty_unit: 'lb' });
    const [setId] = await sets('um|press|x', [100]);
    const attach = (earlierIncluded?: boolean) => attachOld(test.store, { setId, oldId: 'fn-m-1', earlierIncluded });
    expect(await attach()).toEqual({ asks: { name: 'Old', weight: 20, unit: 'lb' } });
    const no = await attach(false) as Joined;
    expect(no.machineId).toBe('fn-m-1');
    expect(await history('fn-m-1')).toEqual([90, 100]);
    await undoJoin(test.store, no);
    expect(await history('fn-m-1')).toEqual([70]);
    expect(await row('um|press|x')).toMatchObject({ empty_weight: 20 });
  });

  it('attaching to one that has it asks about the new set', async () => {
    await machine('fn-m-1', 'Old', null, { empty_weight: 20, empty_unit: 'lb' });
    await machine('um|press|x', null, gymA);
    const [setId] = await sets('um|press|x', [80]);
    expect(await attachOld(test.store, { setId, oldId: 'fn-m-1' })).toEqual({ asks: { name: 'press', weight: 20, unit: 'lb' } });
    await attachOld(test.store, { setId, oldId: 'fn-m-1', earlierIncluded: false });
    expect(await history('fn-m-1')).toEqual([100]);
  });

  it('sets that got it in the settings are not asked about again', async () => {
    await saveExerciseSettings(
      test.store, { exerciseId: 'press', machineId: 'b', gymId: gymB }, { emptyWeight: 20, earlierIncluded: false });
    expect(await join('b', 'a')).toMatchObject({ machineId: 'a' });
    expect(await weights()).toEqual([110, 110, 115]);
  });
});

describe('deleting', () => {
  beforeEach(async () => {
    await machine('a', 'First', gymA);
    await machine('b', 'Second', gymB);
    await sets('a', [90]);
    await sets('b', [100]);
  });
  const available = async (gymId: string) => (await test.store.availableAt(gymId)).some(({ id }) => id === 'press');

  it('a deleted machine comes back with its sets', async () => {
    await deleteMachine(test.store, 'a');
    await deleteMachine(test.store, 'a');
    expect(await yours(gymA)).toEqual([['b', false]]);
    expect(await available(gymA)).toBe(false);
    expect(await deletedMachines(test.store)).toEqual([{ id: 'a', name: 'First', detail: 'Press, at Gym A' }]);
    await bringBack(test.store, 'a');
    expect(await yours(gymA)).toEqual([['a', true], ['b', false]]);
    expect(await history('a')).toEqual([90]);
    expect(await deletedMachines(test.store)).toEqual([]);
  });

  it('keeps the exercise at a gym that has another one', async () => {
    await machine('c', 'Third', gymA);
    await deleteMachine(test.store, 'a');
    expect(await available(gymA)).toBe(true);
  });

  it('comes back without showing the exercise at a gym where it was hidden before', async () => {
    await test.store.put('machine_gyms', { machine_id: 'a', gym_id: gymB });
    await test.store.hideAt('press', null, gymA);
    test.clock.now += 1000;
    await deleteMachine(test.store, 'a');
    await bringBack(test.store, 'a');
    expect(await available(gymA)).toBe(false);
    expect(await yours(gymB)).toEqual([['a', true], ['b', true]]);
  });

  it('comes back alone where the exercise was hidden since', async () => {
    await machine('c', 'Third', gymA);
    await deleteMachine(test.store, 'a');
    test.clock.now += 1000;
    await test.store.hideAt('press', null, gymA);
    await bringBack(test.store, 'a');
    expect(await yours(gymA)).toEqual([['a', true], ['b', false], ['c', false]]);
  });

  it('one that others were joined into takes them along, and brings them back', async () => {
    await joined('a', 'b');
    await deleteMachine(test.store, 'b');
    expect(await yours(gymA)).toEqual([]);
    expect(await deletedMachines(test.store)).toEqual([{ id: 'b', name: 'Second', detail: 'Press, at Gym A and Gym B' }]);
    await bringBack(test.store, 'b');
    expect(await history('b')).toEqual([90, 100]);
    expect(await yours(gymA)).toEqual([['b', true]]);
  });

  it('one that was joined into another deletes and brings back that one', async () => {
    await joined('a', 'b');
    await deleteMachine(test.store, 'a');
    await bringBack(test.store, 'a');
    expect(await history('b')).toEqual([90, 100]);
  });

  it('one in a deleted gym comes back in no gym', async () => {
    await deleteMachine(test.store, 'a');
    await deleteGym(test.store, gymA, NOW);
    expect(await deletedMachines(test.store)).toEqual([{ id: 'a', name: 'First', detail: 'Press' }]);
    await bringBack(test.store, 'a');
    expect(await yours(gymB)).toEqual([['b', true], ['a', false]]);
  });

  it('lists none of a deleted exercise, nor one without a name and sets', async () => {
    await machine('um|press|x', null, gymA);
    await test.store.remove('machines', 'um|press|x');
    expect(await deletedMachines(test.store)).toEqual([]);
    await deleteMachine(test.store, 'a');
    await test.store.remove('exercises', 'press');
    expect(await deletedMachines(test.store)).toEqual([]);
  });
});
