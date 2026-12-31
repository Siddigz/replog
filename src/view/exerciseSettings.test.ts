import { beforeEach, describe, expect, it } from 'vitest';
import type { Kind } from '../core/types';
import { platesFor, readExercise } from './exercise';
import type { ExerciseView } from './exercise';
import { exportCsv } from '../data/transfer';
import { addedText, undoEmptyWeight } from './emptyWeight';
import type { AddedWeight } from './emptyWeight';
import { addExercise, nextReps, nextRest, nextStep, readExerciseSettings, saveExerciseSettings } from './exerciseSettings';
import type { ExerciseChanges } from './exerciseSettings';
import { addGym, chooseGym } from './gyms';
import { startWorkout } from './home';
import { attachOld } from './joining';
import { deleteSet, editSet, logNext, undoDelete } from './logging';
import { UNNAMED } from './machines';
import { readRest } from './rest';
import { settings } from './settings';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { readWorkout } from './workout';

const NOW = at('2026-03-05 18:00');

let test: TestStore;
let gymA: string;
let id: string;

const save = async (exerciseId: string, machineId: string | null, changes: ExerciseChanges): Promise<string | null> =>
  (await saveExerciseSettings(test.store, { exerciseId, machineId, gymId: gymA }, changes)).machineId;
/** Enters the weight with no plates on, and says that earlier weights did not include it. */
const answerNo = async (exerciseId: string, machineId: string | null, emptyWeight: number): Promise<AddedWeight | null> =>
  (await saveExerciseSettings(test.store, { exerciseId, machineId, gymId: gymA }, { emptyWeight, earlierIncluded: false })).added;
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
async function earlier(date: string, exerciseId: string, machineId: string | null, weights: number[], more = {}): Promise<void> {
  const time = at(`${date} 18:00`);
  const workoutId = await test.store.put('workouts', { gym_id: gymA, date, started_at: time, ended_at: time });
  for (const [position, weight] of weights.entries()) {
    await test.store.put('sets', {
      workout_id: workoutId, exercise_id: exerciseId, machine_id: machineId, position, weight, unit: 'lb', reps: 10, logged_at: time, ...more,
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
    await save('bench', null, { note: 'Rack 5', step: 2.5, plates: false });
    expect(await row('exercises', 'bench')).toMatchObject({ note: 'Rack 5', step: 2.5, step_unit: 'lb', plates: 0 });
    await expect(save('bench', null, { unit: 'kg' })).rejects.toThrow();
    await expect(save('bench', null, { name: 'Other' })).rejects.toThrow();
  });

  it('the bar of a barbell stays what it is', async () => {
    await expect(save('bench', null, { emptyWeight: 35 })).rejects.toThrow('bar');
    expect((await read('bench')).emptyWeight).toBe(45);
    // Without a machine of its own, any other kind can have one.
    await save('row', null, { plates: true, emptyWeight: 35 });
    expect((await read('row')).emptyWeight).toBe(35);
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

describe('a machine to choose first', () => {
  beforeEach(async () => {
    await machine('iso', 'Iso Press');
    await machine('red', 'Red Press');
  });

  it('gets no setting before it is chosen, and no third one is made', async () => {
    expect((await screen('press')).mustPick).toBe(true);
    await expect(save('press', null, { note: 'Seat 4' })).rejects.toThrow('which machine');
    expect(await test.store.list('machines')).toHaveLength(2);
    // Those of the exercise do not need one.
    await save('press', null, { rest: 60 });
  });

  it('can be another one', async () => {
    const made = await save('press', UNNAMED, { note: 'Seat 4' });
    expect(await test.store.list('machines')).toHaveLength(3);
    expect(await screen('press', made)).toMatchObject({ machineId: made, note: 'Seat 4' });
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

describe('the unit', () => {
  beforeEach(() => machine('iso', 'Iso Press'));
  const stepIn = async (unit: 'lb' | 'kg') => {
    await save('press', 'iso', { unit });
    return (await read('press', 'iso')).step;
  };

  it('brings the closest step of the new one', async () => {
    await save('press', 'iso', { step: 6 });
    expect(await stepIn('kg')).toBe(2.5);
    expect(await stepIn('lb')).toBe(6);
    await stepIn('kg');
    await save('press', 'iso', { step: 1.25 });
    expect(await stepIn('lb')).toBe(3);
  });

  it('switched there and back leaves the usual step', async () => {
    expect(await stepIn('kg')).toBe(2.5);
    expect(await stepIn('lb')).toBe(5);
    await save('press', 'iso', { step: 5 });
    expect(await stepIn('kg')).toBe(2.5);
    expect(await stepIn('lb')).toBe(5);
  });

  it('does not change a step given with it', async () => {
    await save('press', 'iso', { unit: 'kg', step: 1.25 });
    expect((await read('press', 'iso')).step).toBe(1.25);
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

  it('of exactly 90 s stays its own when the setting is another, until it is changed', async () => {
    const seconds = async () => [(await read('bench')).rest, (await readRest(test.store))!.seconds];
    await log('bench', null, 100);
    await settings(test.store).set('restSeconds', 120);
    await save('bench', null, { rest: 90 });
    expect(await seconds()).toEqual([90, 90]);
    await settings(test.store).set('restSeconds', 150);
    expect(await seconds()).toEqual([90, 90]);
    await save('bench', null, { rest: 75 });
    expect(await seconds()).toEqual([75, 75]);
    await save('bench', null, { rest: 150 });
    await settings(test.store).set('restSeconds', 60);
    expect(await seconds()).toEqual([60, 60]);
  });

  it('goes in steps', () => {
    expect(nextRest(90, 1)).toBe(105);
    expect(nextRest(15, -1)).toBe(15);
    expect(nextRest(600, 1)).toBe(600);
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

describe('the weight of the bar', () => {
  beforeEach(() => test.store.put('exercises', { id: 'EZ-Bar_Curl', name: 'EZ-Bar Curl', kind: 'barbell', everywhere: 1, plates: 1 }));

  it('is a setting of an EZ bar only, 20 lb until it is entered', async () => {
    expect(await read('EZ-Bar_Curl')).toMatchObject({ canSetBar: true, emptyWeight: 20 });
    expect(await read('bench')).toMatchObject({ canSetBar: false, emptyWeight: 45 });
    await expect(save('bench', null, { emptyWeight: 35 })).rejects.toThrow('keeps the weight of its bar');
    await save('EZ-Bar_Curl', null, { emptyWeight: 14 });
    expect((await read('EZ-Bar_Curl')).emptyWeight).toBe(14);
    expect(await screen('EZ-Bar_Curl')).toMatchObject({ startWeight: 14, setup: { emptyWeight: 14 } });
    await expect(save('EZ-Bar_Curl', null, { emptyWeight: 0 })).rejects.toThrow('weighs something');
  });

  it('leaves earlier sets as they are, and does not ask about them', async () => {
    await earlier('2026-03-02', 'EZ-Bar_Curl', null, [50]);
    expect((await read('EZ-Bar_Curl')).asksEarlier).toBe(false);
    const { added } = await saveExerciseSettings(test.store, { exerciseId: 'EZ-Bar_Curl', machineId: null, gymId: gymA }, { emptyWeight: 25 });
    expect(added).toBeNull();
    expect((await screen('EZ-Bar_Curl')).rows[0].last).toBe('50 × 10');
  });
});

describe('the weight with no plates on', () => {
  const weights = async () => (await test.db.all<{ weight: number | null }>('SELECT weight FROM sets ORDER BY rowid')).map(({ weight }) => weight);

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

  it('is not asked about when no earlier set would change', async () => {
    await machine('new', 'New Press', { plates: 1 });
    await earlier('2026-03-01', 'press', 'new', [0], { reps: null, seconds: 30 });
    expect((await read('press', 'new')).asksEarlier).toBe(false);
  });

  it('0 is not entered yet, for a machine as for an exercise', async () => {
    await save('press', 'iso', { emptyWeight: 0 });
    expect(await row('machines', 'iso')).toMatchObject({ empty_weight: null, empty_unit: null });
    expect((await read('press', 'iso')).asksEarlier).toBe(true);
    // As an older version of the app left it.
    await test.store.put('machines', { id: 'iso', empty_weight: 0, empty_unit: 'lb' });
    expect((await read('press', 'iso')).asksEarlier).toBe(true);
    await earlier('2026-03-02', 'row', null, [90]);
    await save('row', null, { emptyWeight: 0 });
    expect((await read('row')).asksEarlier).toBe(true);
  });

  it('yes: earlier weights stay as they are', async () => {
    const before = await test.db.all('SELECT * FROM sets');
    await save('press', 'iso', { emptyWeight: 50, earlierIncluded: true });
    expect(await test.db.all('SELECT * FROM sets')).toEqual(before);
    expect(await screen('press', 'iso')).toMatchObject({ suggestion: { weight: 90 }, rows: [{ last: '90 × 10' }] });
  });

  it('no: it is added to the earlier sets, with those of today', async () => {
    const setId = await log('press', 'iso', 100);
    const added = await answerNo('press', 'iso', 50);
    expect(addedText(added!)).toBe('Added 50 lb to 2 older sets');
    expect(await weights()).toEqual([140, 150]);
    const view = await screen('press', 'iso');
    expect(view).toMatchObject({ rows: [{ last: '140 × 10' }], today: [{ text: '150 × 10' }] });
    expect(platesFor(view.setup, 140)).toEqual({ plates: [45], makes: null });
    expect((await readWorkout(test.store, id, test.clock.now, ZONE))!.done[0].sets).toMatchObject([{ weight: 150 }]);
    // What is typed later is what is saved.
    await editSet(test.store, { workoutId: id, setId, weight: 145, reps: 10, seconds: null }, test.clock.now);
    await log('press', 'iso', 140);
    expect(await weights()).toEqual([140, 145, 140]);
  });

  it('no: a spreadsheet has it too', async () => {
    await answerNo('press', 'iso', 50);
    expect(await exportCsv(test.db)).toContain('2026-03-02,Gym A,press,Iso Press,1,140,lb,10,');
  });

  it('no: a double tap adds it once', async () => {
    const both = await Promise.all([answerNo('press', 'iso', 50), answerNo('press', 'iso', 50)]);
    expect(both.map((one) => one?.sets.length)).toEqual([1, undefined]);
    expect(await weights()).toEqual([140]);
  });

  it('no: is not added again when it is corrected', async () => {
    await answerNo('press', 'iso', 50);
    expect(await answerNo('press', 'iso', 60)).toBeNull();
    expect(await weights()).toEqual([140]);
  });

  it('no: is in the unit of each set', async () => {
    await test.store.put('machines', { id: 'iso', unit: 'kg' });
    await earlier('2026-03-03', 'press', 'iso', [40], { unit: 'kg' });
    expect(addedText((await answerNo('press', 'iso', 20))!)).toBe('Added 20 kg to 2 older sets');
    expect(await weights()).toEqual([134.09, 60]);
  });

  it.each([['a', 'b'], ['b', 'a']])('no: counts for %s merged into %s, before and after', async (from, into) => {
    await machine('a', 'First', { plates: 1 });
    await machine('b', 'Second', { plates: 1 });
    await machine('c', 'Third');
    await earlier('2026-03-01', 'press', 'a', [10]);
    await earlier('2026-03-01', 'press', 'b', [20]);
    await earlier('2026-03-01', 'press', 'c', [30]);
    await test.store.mergeMachines(from, into);
    expect((await answerNo('press', into, 50))!.sets).toHaveLength(2);
    expect(await weights()).toEqual([90, 60, 70, 30]);
    await test.store.mergeMachines(into, 'c');
    expect((await test.store.history({ exerciseId: 'press', machineId: 'c' }, 'lb')).flatMap(({ sets }) => sets.map(({ weight }) => weight)).sort())
      .toEqual([30, 60, 70]);
  });

  it('no: stays when the machine is attached to an old one, whose own sets included it', async () => {
    await machine('fn-m-1', 'Old Press');
    await test.store.remove('machine_gyms', (await test.store.list<{ id: string; machine_id: string }>('machine_gyms'))
      .find((link) => link.machine_id === 'fn-m-1')!.id);
    await earlier('2026-02-20', 'press', 'fn-m-1', [70]);
    const setId = await log('press', 'iso', 100);
    await answerNo('press', 'iso', 50);
    await attachOld(test.store, { setId, oldId: 'fn-m-1', earlierIncluded: true });
    expect(await weights()).toEqual([140, 70, 150]);
    expect(await screen('press', 'fn-m-1')).toMatchObject({ rows: [{ last: '140 × 10' }], today: [{ text: '150 × 10' }] });
  });

  it('no: stays when the workout moves to another gym', async () => {
    const setId = await log('row', null, 100);
    const machineSet = await log('press', UNNAMED, 100);
    const { machine_id: made } = (await row('sets', machineSet))!;
    await answerNo('press', made as string, 50);
    await answerNo('row', null, 25);
    await chooseGym(test.store, await addGym(test.store, 'Gym B', test.clock.now), test.clock.now);
    expect(await row('sets', setId)).toMatchObject({ weight: 125 });
    expect(await row('sets', machineSet)).toMatchObject({ weight: 150 });
  });

  it('no: a set without plates has it, but not a hold, nor one without a weight', async () => {
    await earlier('2026-03-03', 'press', 'iso', [0]);
    await earlier('2026-03-04', 'press', 'iso', [0], { reps: null, seconds: 30 });
    await earlier('2026-03-04', 'press', 'iso', [0], { weight: null });
    expect((await answerNo('press', 'iso', 50))!.sets).toHaveLength(2);
    expect(await weights()).toEqual([140, 50, 0, null]);
  });

  it('no: with only the body, there was nothing to hang plates on', async () => {
    await test.store.put('exercises', { id: 'dip', name: 'dip', kind: 'bodyweight', everywhere: 1, primary_muscles: '["chest"]', plates: 1 });
    await earlier('2026-03-03', 'dip', null, [0, 25]);
    expect((await answerNo('dip', null, 5))!.sets).toHaveLength(1);
    expect(await weights()).toEqual([90, 0, 30]);
  });

  it('no: works for an exercise without machines too', async () => {
    await test.store.put('exercises', { id: 'row', plates: 1 });
    await earlier('2026-03-02', 'row', null, [90]);
    expect(addedText((await answerNo('row', null, 25))!)).toBe('Added 25 lb to 1 older set');
    expect((await screen('row')).suggestion).toMatchObject({ weight: 115 });
  });

  it('no: a deleted set is left alone', async () => {
    const setId = await log('press', 'iso', 100);
    await deleteSet(test.store, { workoutId: id, setId }, test.clock.now);
    expect((await answerNo('press', 'iso', 50))!.sets).toHaveLength(1);
  });

  it('Undo takes it off again, and it is not entered any more', async () => {
    await test.store.put('sets', { id: (await test.db.all<{ id: string }>('SELECT id FROM sets'))[0].id, weight: 90.1 });
    const added = (await answerNo('press', 'iso', 50))!;
    await undoEmptyWeight(test.store, added);
    expect(await weights()).toEqual([90.1]);
    expect(await row('machines', 'iso')).toMatchObject({ empty_weight: null, empty_unit: null });
    expect((await read('press', 'iso')).asksEarlier).toBe(true);
    // A second tap changes nothing.
    await undoEmptyWeight(test.store, added);
    expect(await weights()).toEqual([90.1]);
  });

  it('Undo leaves a set alone that was edited since', async () => {
    const setId = await log('press', 'iso', 100);
    const added = (await answerNo('press', 'iso', 50))!;
    await editSet(test.store, { workoutId: id, setId, weight: 120, reps: 10, seconds: null }, test.clock.now);
    await undoEmptyWeight(test.store, added);
    expect(await weights()).toEqual([90, 120]);
  });

  it('a set edited before Undo does not get it a second time', async () => {
    const setId = await log('press', 'iso', 100);
    const edit = (weight: number) => editSet(test.store, { workoutId: id, setId, weight, reps: 10, seconds: null }, test.clock.now);
    const added = (await answerNo('press', 'iso', 50))!;
    await edit(145);
    await undoEmptyWeight(test.store, added);
    await undoEmptyWeight(test.store, added);
    expect(await weights()).toEqual([90, 145]);
    const again = (await answerNo('press', 'iso', 50))!;
    expect(await weights()).toEqual([140, 145]);
    // Typed once more, now without it, it is like any other.
    await undoEmptyWeight(test.store, again);
    await edit(95);
    await answerNo('press', 'iso', 50);
    expect(await weights()).toEqual([140, 145]);
  });

  it('nor does one that was logged before Undo', async () => {
    const added = (await answerNo('press', 'iso', 50))!;
    await log('press', 'iso', 145);
    await undoEmptyWeight(test.store, added);
    expect(await weights()).toEqual([90, 145]);
    expect(addedText((await answerNo('press', 'iso', 50))!)).toBe('Added 50 lb to 1 older set');
    expect(await weights()).toEqual([140, 145]);
  });

  it('nor does one that was deleted meanwhile and came back', async () => {
    const setId = await log('press', 'iso', 100);
    const added = (await answerNo('press', 'iso', 50))!;
    await deleteSet(test.store, { workoutId: id, setId }, test.clock.now);
    await undoEmptyWeight(test.store, added);
    await undoDelete(test.store, { workoutId: id, setId }, test.clock.now);
    await answerNo('press', 'iso', 50);
    expect(await weights()).toEqual([140, 150]);
  });

  it('Undo works for an exercise without machines, and on a machine that was attached since', async () => {
    await earlier('2026-03-02', 'row', null, [90]);
    await undoEmptyWeight(test.store, (await answerNo('row', null, 25))!);
    expect(await row('exercises', 'row')).toMatchObject({ bar_weight: null, bar_unit: null });
    await machine('fn-m-1', 'Old Press');
    const setId = await log('press', 'iso', 100);
    const added = (await answerNo('press', 'iso', 50))!;
    await attachOld(test.store, { setId, oldId: 'fn-m-1' });
    await undoEmptyWeight(test.store, added);
    expect((await read('press', 'fn-m-1')).emptyWeight).toBe(0);
    expect(await weights()).toEqual([90, 90, 100]);
  });

  it('Undo changes all or nothing', async () => {
    const added = (await answerNo('press', 'iso', 50))!;
    await test.store.remove('machines', 'iso');
    await expect(undoEmptyWeight(test.store, added)).rejects.toThrow();
    expect(await weights()).toEqual([140]);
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
      await saveExerciseSettings(inside, { exerciseId: 'bench', machineId: null, gymId: gymA }, { kind: 'machine' });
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
