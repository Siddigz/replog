import { beforeEach, describe, expect, it } from 'vitest';
import type { Kind } from '../core/types';
import { platesFor, readExercise } from './exercise';
import type { ExerciseView } from './exercise';
import { addExercise, nextReps, nextRest, nextStep, readExerciseSettings, saveExerciseSettings } from './exerciseSettings';
import type { ExerciseChanges } from './exerciseSettings';
import { addGym } from './gyms';
import { startWorkout } from './home';
import { editSet, logNext } from './logging';
import { readRest } from './rest';
import { settings } from './settings';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { readWorkout } from './workout';

const NOW = at('2026-03-05 18:00');

let test: TestStore;
let gymA: string;
let id: string;

const save = (exerciseId: string, machineId: string | null, changes: ExerciseChanges) =>
  saveExerciseSettings(test.store, { exerciseId, machineId, gymId: gymA }, changes, test.clock.now);
const read = (exerciseId: string, machineId: string | null = null) =>
  readExerciseSettings(test.store, { exerciseId, machineId, gymId: gymA });
const screen = async (exerciseId: string, machineId: string | null = null): Promise<ExerciseView> =>
  (await readExercise(test.store, { exerciseId, machineId, workoutId: id }, test.clock.now, ZONE))!;
const row = (table: string, rowId: string) => test.store.get<Record<string, unknown>>(table, rowId);

async function machine(machineId: string, name: string | null, more = {}): Promise<void> {
  await test.store.put('machines', { id: machineId, exercise_id: 'press', name, ...more });
  await test.store.put('machine_gyms', { machine_id: machineId, gym_id: gymA });
  await test.store.put('exercise_gyms', { exercise_id: 'press', gym_id: gymA, available: 1 });
}

/** A workout that is over. */
async function earlier(date: string, exerciseId: string, machineId: string | null, weights: number[]): Promise<void> {
  const time = at(`${date} 18:00`);
  const workoutId = await test.store.put('workouts', { gym_id: gymA, date, started_at: time, ended_at: time });
  for (const [position, weight] of weights.entries()) {
    await test.store.put('sets', {
      workout_id: workoutId, exercise_id: exerciseId, machine_id: machineId, position, weight, unit: 'lb', reps: 10, logged_at: time,
    });
  }
}

const log = async (exerciseId: string, machineId: string | null, weight: number) => {
  test.clock.now += 60_000;
  const { next } = await screen(exerciseId, machineId);
  const result = await logNext(test.store, {
    workoutId: id, exerciseId, machineId, number: next, unit: 'lb', weight, reps: 10, seconds: null, suggestedReps: null,
  }, test.clock.now);
  if (typeof result === 'string') throw new Error(result);
  return result.id;
};

beforeEach(async () => {
  test = await openTestStore(NOW);
  const exercise = (key: string, kind: Kind, more = {}) => test.store.put('exercises', {
    id: key, name: key, kind, everywhere: kind === 'machine' ? 0 : 1, primary_muscles: '["chest"]', ...more,
  });
  await exercise('bench', 'barbell');
  await exercise('press', 'machine');
  await exercise('row', 'other');
  gymA = await addGym(test.store, 'Gym A', NOW);
  id = await startWorkout(test.store, NOW, ZONE);
});

describe('where settings go', () => {
  it('machine settings do not change the exercise', async () => {
    await machine('iso', 'Iso Press');
    await machine('red', 'Red Press');
    const before = await row('exercises', 'press');
    await save('press', 'iso', { name: ' New Name ', note: 'Seat 4', unit: 'kg', step: 7.5, plates: true, emptyWeight: 20 });
    expect(await row('exercises', 'press')).toEqual(before);
    expect(await row('machines', 'iso')).toMatchObject({
      name: 'New Name', note: 'Seat 4', unit: 'kg', step: 7.5, step_unit: 'kg', plates: 1, empty_weight: 20, empty_unit: 'kg',
    });
    expect(await read('press', 'red')).toMatchObject({ name: 'Red Press', note: '', unit: 'lb', step: 5, plates: false });
  });

  it('rest and reps are of the exercise, on every machine', async () => {
    await machine('iso', 'Iso Press');
    await machine('red', 'Red Press');
    await save('press', 'iso', { rest: 120, reps: { min: 5, max: 8 } });
    expect(await read('press', 'red')).toMatchObject({ rest: 120, reps: { min: 5, max: 8 } });
  });

  it('those of a barbell are of the exercise', async () => {
    expect(await read('bench')).toMatchObject({ name: null, onMachine: false, plates: true, emptyWeight: 45, step: 5 });
    await save('bench', null, { note: 'Rack 5', step: 2.5, plates: false, emptyWeight: 35 });
    expect(await row('exercises', 'bench')).toMatchObject({ note: 'Rack 5', step: 2.5, step_unit: 'lb', plates: 0, bar_weight: 35, bar_unit: 'lb' });
    await expect(save('bench', null, { unit: 'kg' })).rejects.toThrow();
    await expect(save('bench', null, { name: 'Other' })).rejects.toThrow();
  });

  it('go to the machine that a merged one counts as', async () => {
    await machine('a', 'First');
    await machine('b', 'Second');
    await test.store.mergeMachines('a', 'b');
    await save('press', 'a', { name: 'Third', note: 'Seat 2' });
    expect(await row('machines', 'a')).toMatchObject({ name: 'First', note: null });
    expect(await screen('press', 'a')).toMatchObject({ title: 'Third', note: 'Seat 2', machineId: 'b' });
  });

  it('are refused for a deleted machine or exercise', async () => {
    await machine('iso', 'Iso Press');
    await test.store.remove('machines', 'iso');
    await expect(save('press', 'iso', { note: 'Seat 4' })).rejects.toThrow('deleted');
    await expect(read('press', 'iso')).rejects.toThrow('deleted');
    await test.store.remove('exercises', 'bench');
    await expect(save('bench', null, { note: 'Rack 5' })).rejects.toThrow('deleted');
  });

  it('an empty name is refused', async () => {
    await machine('iso', 'Iso Press');
    await expect(save('press', 'iso', { name: '  ', note: 'Seat 4' })).rejects.toThrow('name');
    expect(await row('machines', 'iso')).toMatchObject({ name: 'Iso Press', note: null });
  });

  it('a note that is emptied is gone, also where the exercise has one', async () => {
    await test.store.put('exercises', { id: 'press', note: 'Elbows in' });
    await machine('iso', 'Iso Press');
    expect((await read('press', 'iso')).note).toBe('Elbows in');
    await save('press', 'iso', { note: ' ' });
    expect((await read('press', 'iso')).note).toBe('');
    expect((await screen('press', 'iso')).note).toBeFalsy();
  });
});

describe('a machine that is not added yet', () => {
  it('is made by its first setting, and the next set goes to it', async () => {
    const made = await save('press', null, { name: 'Iso Press' });
    expect(await screen('press')).toMatchObject({ title: 'Iso Press', machineId: made });
    await log('press', null, 50);
    expect(await test.store.list('machines')).toHaveLength(1);
    expect((await test.store.setsOf(id))[0].machine_id).toBe(made);
  });

  it('is not made by a setting of the exercise', async () => {
    expect(await save('press', null, { rest: 60 })).toBeNull();
    expect(await test.store.list('machines')).toEqual([]);
  });

  it('is another one than a machine that sets without a name count as', async () => {
    await log('press', null, 50);
    const [unnamed] = await test.store.list<{ id: string }>('machines');
    await machine('iso', 'Iso Press');
    await test.store.mergeMachines(unnamed.id, 'iso');
    const made = await save('press', null, { name: 'Second Press' });
    expect(made).not.toBe('iso');
    expect(await row('machines', 'iso')).toMatchObject({ name: 'Iso Press' });
  });
});

describe('the exercise screen follows', () => {
  beforeEach(async () => {
    await machine('iso', 'Iso Press');
    await earlier('2026-03-02', 'press', 'iso', [100]);
  });

  it('the plates, and the weight with none on', async () => {
    expect(platesFor((await screen('press', 'iso')).setup, 100)).toBeNull();
    await save('press', 'iso', { plates: true, emptyWeight: 10 });
    expect(platesFor((await screen('press', 'iso')).setup, 100)).toEqual({ plates: [45], makes: null });
  });

  it('the step, the reps and the unit', async () => {
    await save('press', 'iso', { reps: { min: 8, max: 10 } });
    expect((await screen('press', 'iso')).suggestion).toEqual({ weight: 105, reps: 8 });
    await save('press', 'iso', { step: 20 });
    expect((await screen('press', 'iso')).suggestion).toEqual({ weight: 120, reps: 8 });
    await save('press', 'iso', { unit: 'kg', step: 2.5 });
    expect(await screen('press', 'iso')).toMatchObject({ suggestion: { weight: 47.5, reps: 8 }, setup: { unit: 'kg', step: 2.5 } });
  });
});

describe('rest', () => {
  it('follows the setting until it is changed', async () => {
    await settings(test.store).set('restSeconds', 120);
    expect((await read('bench')).rest).toBe(120);
    await save('bench', null, { rest: 60 });
    await log('bench', null, 100);
    expect((await readRest(test.store))!.seconds).toBe(60);
  });

  it('set to what the setting is, follows it again', async () => {
    await save('bench', null, { rest: 60 });
    await settings(test.store).set('restSeconds', 120);
    await save('bench', null, { rest: 120 });
    await settings(test.store).set('restSeconds', 150);
    expect((await read('bench')).rest).toBe(150);
  });

  it('passes over 90 when the setting is another, since that would mean the setting', () => {
    expect(nextRest(90, 1, 90)).toBe(105);
    expect(nextRest(105, -1, 90)).toBe(90);
    expect(nextRest(105, -1, 120)).toBe(75);
    expect(nextRest(75, 1, 120)).toBe(105);
    expect(nextRest(15, -1, 90)).toBe(15);
    expect(nextRest(600, 1, 90)).toBe(600);
  });
});

it('steps through the usual reps and weight steps, from any number', () => {
  expect(nextReps({ min: 8, max: 12 }, 1)).toEqual({ min: 10, max: 15 });
  expect(nextReps({ min: 8, max: 12 }, -1)).toEqual({ min: 6, max: 10 });
  expect(nextReps({ min: 7, max: 9 }, 1)).toEqual({ min: 8, max: 12 });
  expect(nextReps({ min: 1, max: 3 }, -1)).toEqual({ min: 1, max: 3 });
  expect(nextStep(5, 1, 'lb')).toBe(6);
  expect(nextStep(5, -1, 'lb')).toBe(4);
  expect(nextStep(2.25, 1, 'kg')).toBe(2.5);
  expect(nextStep(0.5, -1, 'kg')).toBe(0.5);
});

describe('the weight with no plates on', () => {
  const rows = () => test.db.all('SELECT * FROM sets ORDER BY id');

  beforeEach(async () => {
    await machine('iso', 'Iso Press', { plates: 1 });
    await earlier('2026-03-02', 'press', 'iso', [90]);
  });

  it('is asked about the first time only, and only with earlier weights', async () => {
    expect((await read('press', 'iso')).asksEarlier).toBe(true);
    await save('press', 'iso', { emptyWeight: 50, earlierIncluded: true });
    expect((await read('press', 'iso')).asksEarlier).toBe(false);
    await machine('new', 'New Press', { plates: 1 });
    expect((await read('press', 'new')).asksEarlier).toBe(false);
    // A bar always counted.
    await earlier('2026-03-01', 'bench', null, [90]);
    expect((await read('bench')).asksEarlier).toBe(false);
  });

  it('yes: earlier weights stay as they are', async () => {
    const before = await rows();
    await save('press', 'iso', { emptyWeight: 50, earlierIncluded: true });
    expect(await rows()).toEqual(before);
    expect(await screen('press', 'iso')).toMatchObject({ suggestion: { weight: 90 }, rows: [{ last: '90 × 10' }] });
  });

  it('no: old sets are not changed, and it is added to them when they are compared', async () => {
    const before = await rows();
    await save('press', 'iso', { emptyWeight: 50, earlierIncluded: false });
    expect(await rows()).toEqual(before);
    const view = await screen('press', 'iso');
    expect(view).toMatchObject({ suggestion: { weight: 140, reps: 11 }, rows: [{ last: '140 × 10' }] });
    expect(platesFor(view.setup, 140)).toEqual({ plates: [45], makes: null });
    // A new set has it already, and the same weight is no record.
    await log('press', 'iso', 140);
    expect((await test.store.setsOf(id))[0]).toMatchObject({ weight: 140, added: 0 });
    expect((await screen('press', 'iso')).today).toMatchObject([{ text: '140 × 10', record: false }]);
  });

  it('no: follows a later correction, and sets on a machine merged into it', async () => {
    await machine('b', 'Second');
    await test.store.mergeMachines('iso', 'b');
    await test.store.put('machines', { id: 'b', plates: 1 });
    await save('press', 'iso', { emptyWeight: 50, earlierIncluded: false });
    await save('press', 'iso', { emptyWeight: 60 });
    expect((await screen('press', 'iso')).suggestion).toMatchObject({ weight: 150 });
  });

  it('no: counts for a set of today from before, which can still be changed', async () => {
    const setId = await log('press', 'iso', 90);
    test.clock.now += 60_000;
    await save('press', 'iso', { emptyWeight: 50, earlierIncluded: false });
    expect((await screen('press', 'iso')).today).toMatchObject([{ weight: 140, text: '140 × 10' }]);
    expect((await readWorkout(test.store, id, test.clock.now, ZONE))!.done[0].sets).toMatchObject([{ weight: 140 }]);
    await editSet(test.store, { workoutId: id, setId, weight: 150, reps: 10, seconds: null }, test.clock.now);
    expect((await screen('press', 'iso')).today).toMatchObject([{ weight: 150 }]);
    expect(await row('sets', setId)).toMatchObject({ weight: 100 });
  });

  it('no: works for an exercise without machines too', async () => {
    await test.store.put('exercises', { id: 'row', plates: 1 });
    await earlier('2026-03-02', 'row', null, [90]);
    await save('row', null, { emptyWeight: 25, earlierIncluded: false });
    expect((await screen('row')).suggestion).toMatchObject({ weight: 115 });
  });
});

describe('the kind', () => {
  it('can change while there are no sets', async () => {
    expect((await read('bench')).canChangeKind).toBe(true);
    await save('bench', null, { kind: 'cable' });
    expect(await row('exercises', 'bench')).toMatchObject({ kind: 'cable', plates: 0, everywhere: 0 });
    // It stays on the list of this gym.
    expect((await test.store.availableAt(gymA)).map((one) => one.id)).toContain('bench');
    await save('bench', null, { kind: 'barbell' });
    expect(await row('exercises', 'bench')).toMatchObject({ kind: 'barbell', plates: 1, everywhere: 1 });
  });

  it('cannot change once there is a set', async () => {
    await log('bench', null, 100);
    expect((await read('bench')).canChangeKind).toBe(false);
    await expect(save('bench', null, { kind: 'machine' })).rejects.toThrow('sets');
    expect(await row('exercises', 'bench')).toMatchObject({ kind: 'barbell' });
  });

  it('cannot change after a set in the same transaction', async () => {
    await expect(test.store.transaction(async (inside) => {
      await inside.logSet({
        workoutId: id, exerciseId: 'bench', machineId: null, weight: 100, unit: 'lb', reps: 5, seconds: null, suggestedReps: null,
      });
      await saveExerciseSettings(inside, { exerciseId: 'bench', machineId: null, gymId: gymA }, { kind: 'machine' }, NOW);
    })).rejects.toThrow('sets');
    expect(await row('exercises', 'bench')).toMatchObject({ kind: 'barbell' });
    expect(await test.store.setsOf(id)).toEqual([]);
  });
});

describe('a new exercise', () => {
  const add = (more = {}) => addExercise(test.store, { name: 'Sled Push', kind: 'other', muscles: ['quadriceps'], ...more }, gymA);

  it('needs a name, a kind and a main muscle', async () => {
    await expect(add({ name: ' ' })).rejects.toThrow('name');
    await expect(add({ kind: 'sled' })).rejects.toThrow();
    await expect(add({ muscles: [] })).rejects.toThrow('muscle');
    const made = await add({ name: '  Sled Push ' });
    expect(await row('exercises', made)).toMatchObject({ name: 'Sled Push', kind: 'other', custom: 1, everywhere: 1, primary_muscles: '["quadriceps"]' });
  });

  it('on a machine is at this gym only', async () => {
    const made = await add({ kind: 'machine' });
    expect(await row('exercises', made)).toMatchObject({ everywhere: 0 });
    expect((await test.store.availableAt(gymA)).map((one) => one.id)).toContain(made);
  });

  it('a double tap on Save makes one exercise', async () => {
    const [one, other] = await Promise.all([add(), add()]);
    expect(one).toBe(other);
    expect((await test.store.candidates()).filter(({ name }) => name === 'Sled Push')).toHaveLength(1);
    expect(await add({ kind: 'machine' })).not.toBe(one);
  });
});
