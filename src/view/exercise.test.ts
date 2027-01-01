import { beforeEach, describe, expect, it } from 'vitest';
import type { LogSet } from '../data/store';
import { markedRow, platesFor, readExercise, reasonText } from './exercise';
import type { ExerciseView } from './exercise';
import { readExerciseSettings, saveExerciseSettings } from './exerciseSettings';
import type { ExerciseChanges } from './exerciseSettings';
import { addGym, chooseGym } from './gyms';
import { startWorkout } from './home';
import { attachOld } from './joining';
import { newBefore, switchPlace } from './places';
import { deleteSet, editSet, logNext, undoDelete } from './logging';
import type { Logged, NextSet } from './logging';
import { UNNAMED, answerSame } from './machines';
import { isJustOver, readRest, restLeft } from './rest';
import { settings } from './settings';
import { at, openTestStore, ZONE } from './testStore';
import { readWorkout } from './workout';
import type { TestStore } from './testStore';

const NOW = at('2026-03-05 18:00');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let test: TestStore;
let gymA: string;
let id: string;

const read = async (exerciseId: string, machineId: string | null = null): Promise<ExerciseView> =>
  (await readExercise(test.store, { exerciseId, machineId, workoutId: id }, test.clock.now, ZONE))!;

/** Presses Log set with the numbers on screen, or with others. */
async function press(exerciseId: string, more: Partial<NextSet> = {}): Promise<Logged> {
  test.clock.now += MINUTE;
  const { next, suggestion, setup } = await read(exerciseId, more.machineId ?? null);
  const boxes = suggestion && 'seconds' in suggestion
    ? { weight: 0, reps: null, seconds: suggestion.seconds, suggestedReps: null }
    : { weight: suggestion?.weight ?? 0, reps: suggestion?.reps ?? 1, seconds: null, suggestedReps: suggestion?.reps ?? null };
  return logNext(test.store, {
    workoutId: id, exerciseId, machineId: null, number: next, unit: setup.unit, ...boxes, ...more,
  }, test.clock.now);
}

type Amount = [weight: number, reps: number];

/** Logs a workout that is over. */
async function earlier(
  date: string, exerciseId: string, sets: Amount[], more: Partial<LogSet> = {}, gymId: string | null = gymA,
): Promise<void> {
  const { now } = test.clock;
  test.clock.now = at(`${date} 18:00`);
  const workoutId = await test.store.put('workouts', {
    gym_id: gymId, date, started_at: test.clock.now, ended_at: test.clock.now,
  });
  for (const [weight, reps] of sets) {
    await test.store.logSet({
      workoutId, exerciseId, machineId: null, weight, unit: 'lb', reps, seconds: null, suggestedReps: null, ...more,
    });
  }
  test.clock.now = now;
}

async function machine(machineId: string, name: string | null, gymId: string | null = gymA, more = {}): Promise<void> {
  await test.store.put('machines', { id: machineId, exercise_id: 'press', name, ...more });
  if (gymId === null) return;
  await test.store.put('machine_gyms', { machine_id: machineId, gym_id: gymId });
  await test.store.put('exercise_gyms', { exercise_id: 'press', gym_id: gymId, available: 1 });
}

/** A machine as the FitNotes import leaves it, with one old workout. */
async function oldMachine(machineId: string, name: string, sets: Amount[] = [[90, 10]]): Promise<void> {
  await machine(machineId, name, null);
  const time = at('2026-02-27 12:00');
  const workoutId = await test.store.put('workouts', { id: 'fn-w-2026-02-27', date: '2026-02-27', started_at: time, ended_at: time });
  for (const [position, [weight, reps]] of sets.entries()) {
    await test.store.put('sets', {
      workout_id: workoutId, exercise_id: 'press', machine_id: machineId, position, weight, unit: 'lb', reps, logged_at: time,
    });
  }
}

const table = (view: ExerciseView) => view.rows.map(({ last, today, hint }) => [last, today?.text ?? null, hint]);

beforeEach(async () => {
  test = await openTestStore(NOW);
  const exercise = (key: string, kind: string, primary: string[], more = {}) => test.store.put('exercises', {
    id: key, name: key, kind, everywhere: kind === 'machine' ? 0 : 1,
    primary_muscles: JSON.stringify(primary), secondary_muscles: '["triceps"]', ...more,
  });
  await exercise('bench', 'barbell', ['chest']);
  await exercise('fly', 'dumbbell', ['chest']);
  await exercise('press', 'machine', ['shoulders']);
  await exercise('dip', 'bodyweight', ['chest']);
  await exercise('hang', 'bodyweight', ['forearms'], { measure: 'time' });
  gymA = await addGym(test.store, 'Gym A', NOW);
  id = await startWorkout(test.store, NOW, ZONE);
});

describe('the numbers in the boxes', () => {
  it('the boxes follow the suggestion after each set', async () => {
    await earlier('2026-03-02', 'bench', [[95, 12], [135, 10], [185, 8]]);
    expect(await read('bench')).toMatchObject({ next: 1, suggestion: { weight: 95, reps: 12 }, reason: null });
    await press('bench');
    expect(await read('bench')).toMatchObject({ next: 2, suggestion: { weight: 135, reps: 10 } });
    await press('bench');
    const view = await read('bench');
    expect(view).toMatchObject({ next: 3, suggestion: { weight: 185, reps: 9 } });
    expect(table(view)).toEqual([
      ['95 × 12', '95 × 12', null], ['135 × 10', '135 × 10', null], ['185 × 8', null, 'One more rep'],
    ]);
    await press('bench');
    // Past last time's sets, the one just logged again.
    expect(await read('bench')).toMatchObject({ next: 4, suggestion: { weight: 185, reps: 9 } });
  });

  it('a heavier set than suggested shifts the ones after it', async () => {
    await earlier('2026-03-02', 'bench', [[95, 12], [135, 10]]);
    await press('bench', { weight: 105 });
    const view = await read('bench');
    expect(view.suggestion).toEqual({ weight: 145, reps: 11 });
    expect(view.rows[1].hint).toBe('10 lb more');
  });

  it('is empty the first time, and then repeats the set just logged', async () => {
    const first = await read('bench');
    expect(first).toMatchObject({ next: 1, suggestion: null, reason: null });
    expect(table(first)).toEqual([[null, null, null]]);
    await press('bench', { weight: 65, reps: 10 });
    expect(await read('bench')).toMatchObject({ next: 2, suggestion: { weight: 65, reps: 10 } });
  });

  it('a guess moves by reps', async () => {
    const gymB = await addGym(test.store, 'Gym B', NOW);
    await chooseGym(test.store, gymA, NOW);
    await machine('other', 'Red Press', gymB);
    await machine('new', 'Blue Press');
    await earlier('2026-03-02', 'press', [[100, 10]], { machineId: 'other' }, gymB);
    expect(await read('press', 'new')).toMatchObject({
      suggestion: { weight: 80, reps: 10 }, reason: 'A guess from another machine',
    });
    await press('press', { machineId: 'new', reps: 12 });
    expect((await read('press', 'new')).suggestion).toEqual({ weight: 85, reps: 10 });
    await press('press', { machineId: 'new', weight: 85, reps: 8 });
    expect((await read('press', 'new')).suggestion).toEqual({ weight: 80, reps: 10 });
  });

  it('kg machine in a lb app shows kg', async () => {
    await machine('kilos', 'Kilo Press', gymA, { unit: 'kg' });
    await earlier('2026-03-02', 'press', [[40, 8]], { machineId: 'kilos', unit: 'kg' });
    const view = await read('press', 'kilos');
    expect(view.setup).toMatchObject({ unit: 'kg', step: 2.5 });
    expect(view.suggestion).toEqual({ weight: 40, reps: 9 });
    await press('press', { machineId: 'kilos' });
    expect((await test.store.setsOf(id))[0]).toMatchObject({ weight: 40, unit: 'kg', reps: 9 });
  });

  it('shows weights from the other unit with one decimal, and suggests one that can be set', async () => {
    await earlier('2026-03-02', 'fly', [[45, 8]]);
    await settings(test.store).set('unit', 'kg');
    const view = await read('fly');
    expect(table(view)).toEqual([['20.4 × 8', null, null]]);
    expect(view.suggestion).toEqual({ weight: 20, reps: 9 });
  });

  describe('after the unit is changed in the middle of a workout', () => {
    const toKg = () => saveExerciseSettings(test.store, { exerciseId: 'press', machineId: 'iso', gymId: gymA }, { unit: 'kg' });

    it('goes on with a weight that can be set, and shows what was logged', async () => {
      await machine('iso', 'Iso Press');
      await earlier('2026-03-02', 'press', [[102, 10], [102, 10]], { machineId: 'iso' });
      await press('press', { machineId: 'iso', weight: 102, reps: 10 });
      await toKg();
      const view = await read('press', 'iso');
      expect(view).toMatchObject({ suggestion: { weight: 47.5 }, today: [{ text: '46.3 × 10', weight: 102, unit: 'lb' }] });
      await press('press', { machineId: 'iso' });
      // More sets than last time repeat the last one.
      expect((await read('press', 'iso')).suggestion).toMatchObject({ weight: 47.5 });
    });

    it('also without a last time, and after a guess', async () => {
      await machine('iso', 'Iso Press');
      await press('press', { machineId: 'iso', weight: 102, reps: 10 });
      await toKg();
      expect((await read('press', 'iso')).suggestion).toEqual({ weight: 47.5, reps: 10 });
      await machine('red', 'Red Press');
      await earlier('2026-03-02', 'press', [[120, 8]], { machineId: 'red' });
      expect((await read('press', 'iso')).suggestion).toEqual({ weight: 50, reps: 8 });
    });
  });

  it('a body-weight exercise shows only reps until weight is added', async () => {
    expect((await read('dip')).noWeight).toBe(true);
    await earlier('2026-03-02', 'dip', [[0, 8], [25, 5]]);
    expect(table(await read('dip')).map(([last]) => last)).toEqual(['8 reps', '25 × 5']);
  });

  it('a hold aims for 5 seconds more than the longest one', async () => {
    await earlier('2026-03-02', 'hang', [[0, 0]], { reps: null, seconds: 40 });
    const view = await read('hang');
    expect(view.suggestion).toEqual({ seconds: 45 });
    expect(table(view)).toEqual([['40 s', null, '5 s more']]);
    await press('hang');
    expect(await read('hang')).toMatchObject({ next: 2, suggestion: { seconds: 45 } });
    expect(table(await read('hang'))).toEqual([['40 s', '45 s', null]]);
  });
});

describe('why the numbers are what they are', () => {
  it('a break gives the lighter reason in weeks', async () => {
    await earlier('2026-01-22', 'bench', [[200, 8]]);
    expect(await read('bench')).toMatchObject({
      suggestion: { weight: 180, reps: 8 }, reason: 'Lighter today, after 6 weeks without chest',
    });
  });

  it('three weeks off repeat last time', async () => {
    await earlier('2026-02-12', 'bench', [[200, 8]]);
    expect(await read('bench')).toMatchObject({
      suggestion: { weight: 200, reps: 8 }, reason: 'Same as last time, after 3 weeks off',
    });
  });

  it('says when only this exercise was not done', async () => {
    await earlier('2026-02-05', 'bench', [[200, 8]]);
    for (const day of ['02-12', '02-19', '02-28']) await earlier(`2026-${day}`, 'fly', [[40, 10]]);
    expect(await read('bench')).toMatchObject({
      suggestion: { weight: 200, reps: 8 }, reason: 'Same as last time, after 4 weeks without this exercise',
    });
  });

  it('does not say lighter once a heavier set was done', async () => {
    await earlier('2026-01-22', 'bench', [[150, 10], [200, 8], [200, 8]]);
    await press('bench');
    expect((await read('bench')).reason).toBe('Lighter today, after 6 weeks without chest');
    await press('bench', { weight: 205 });
    expect(await read('bench')).toMatchObject({ suggestion: { weight: 205 }, reason: null });
  });

  it('does not say the same as last time once it is not', async () => {
    await earlier('2026-02-12', 'bench', [[100, 10], [150, 8], [200, 6]]);
    await press('bench');
    expect((await read('bench')).reason).toBe('Same as last time, after 3 weeks off');
    await press('bench', { weight: 170 });
    expect(await read('bench')).toMatchObject({ suggestion: { weight: 220 }, reason: null });
    await press('bench');
    expect(await read('bench')).toMatchObject({ next: 4, suggestion: { weight: 220 }, reason: null });
  });

  it('says nothing about a set more than last time, or after more reps than last time', async () => {
    await earlier('2026-02-12', 'bench', [[100, 10], [150, 8]]);
    await press('bench', { reps: 12 });
    expect((await read('bench')).reason).toBeNull();
    await earlier('2026-02-12', 'fly', [[40, 10]]);
    await press('fly');
    expect(await read('fly')).toMatchObject({ next: 2, reason: null });
  });

  it('a set that went worse than planned does not hide the reason', async () => {
    await earlier('2026-01-22', 'bench', [[150, 10], [200, 8]]);
    await press('bench', { reps: 7 });
    expect((await read('bench')).reason).toBe('Lighter today, after 6 weeks without chest');
  });

  it('a guess is no longer one once a set was done', async () => {
    const gymB = await addGym(test.store, 'Gym B', NOW);
    await chooseGym(test.store, gymA, NOW);
    await machine('other', 'Red Press', gymB);
    await machine('new', 'Blue Press');
    await earlier('2026-03-02', 'press', [[100, 10]], { machineId: 'other' }, gymB);
    await press('press', { machineId: 'new', reps: 12 });
    expect((await read('press', 'new')).reason).toBeNull();
  });

  it('a hold is not shorter once a longer one was done', async () => {
    await earlier('2026-01-22', 'hang', [[0, 0], [0, 0]], { reps: null, seconds: 60 });
    await press('hang', { seconds: 50 });
    expect((await read('hang')).reason).toBe('Shorter today, after 6 weeks without forearms');
    await press('hang', { seconds: 65 });
    expect((await read('hang')).reason).toBeNull();
  });

  it('a weight rounded into the other unit is about the same', async () => {
    await earlier('2026-02-12', 'fly', [[45, 8]]);
    await settings(test.store).set('unit', 'kg');
    expect(await read('fly')).toMatchObject({
      suggestion: { weight: 20, reps: 8 }, reason: 'About the same as last time, after 3 weeks off',
    });
  });

  it('says which weight a comeback builds up to', async () => {
    await earlier('2026-01-10', 'bench', [[185, 8]]);
    await earlier('2026-03-02', 'bench', [[165, 8]]);
    expect(await read('bench')).toMatchObject({
      suggestion: { weight: 170, reps: 8 }, reason: 'Building back up to 185 lb',
    });
  });

  it('does not say lighter when nothing is', async () => {
    await earlier('2026-01-22', 'dip', [[0, 10]]);
    expect((await read('dip')).reason).toBe('Same as last time, after 6 weeks off');
    await earlier('2026-01-23', 'dip', [[0, 20]]);
    expect((await read('dip')).reason).toBe('Fewer reps today, after 6 weeks off');
  });

  it('a hold is shorter after a break', async () => {
    await earlier('2026-01-22', 'hang', [[0, 0]], { reps: null, seconds: 60 });
    expect(await read('hang')).toMatchObject({
      suggestion: { seconds: 55 }, reason: 'Shorter today, after 6 weeks without forearms',
    });
  });

  it('calls the upper back one muscle', () => {
    const reason = { mode: 'lighter', daysAway: 42, rested: 'muscle' } as const;
    expect(reasonText(reason, { less: 'Lighter', muscles: ['lats', 'middle back'] })).toBe('Lighter today, after 6 weeks without back');
  });
});

describe('logging', () => {
  it('a double log saves one set', async () => {
    const set: NextSet = {
      workoutId: id, exerciseId: 'press', machineId: null, number: 1, weight: 50, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
    };
    const both = await Promise.all([logNext(test.store, set, NOW), logNext(test.store, set, NOW)]);
    expect(both[1]).toBe('already');
    expect(await test.store.setsOf(id)).toHaveLength(1);
    expect(await test.store.list('machines')).toHaveLength(1);
  });

  it('saves nothing in a workout that is over', async () => {
    await press('bench', { weight: 100 });
    test.clock.now += 3 * HOUR;
    const set = { weight: 100, reps: 8, number: 2 };
    expect(await logNext(test.store, {
      workoutId: id, exerciseId: 'bench', machineId: null, unit: 'lb', seconds: null, suggestedReps: null, ...set,
    }, test.clock.now)).toBe('closed');
    expect(await test.store.setsOf(id)).toHaveLength(1);
    expect((await test.store.get<{ ended_at: number }>('workouts', id))!.ended_at).not.toBeNull();
  });

  it.each([
    ['no reps', { reps: 0 }], ['half a rep', { reps: 1.5 }], ['a weight below 0', { weight: -5 }],
    ['an enormous weight', { weight: 100_000 }], ['a weight that is no number', { weight: NaN }],
    ['neither reps nor seconds', { reps: null }],
  ])('refuses %s', async (_, wrong) => {
    await expect(press('bench', { weight: 100, reps: 8, ...wrong })).rejects.toThrow('Not a set');
    expect(await test.store.setsOf(id)).toHaveLength(0);
  });

  it('marks a record, and not on the first day', async () => {
    await press('bench', { weight: 100, reps: 8 });
    await press('bench', { weight: 110, reps: 8 });
    expect((await read('bench')).today.map(({ record }) => record)).toEqual([false, false]);
    await earlier('2026-03-02', 'bench', [[105, 8]]);
    expect((await read('bench')).today.map(({ record }) => record)).toEqual([false, true]);
  });

  it('changes, deletes and brings back a set', async () => {
    await press('bench', { weight: 100, reps: 8 });
    await press('bench', { weight: 110, reps: 8 });
    const [first] = (await read('bench')).today;
    expect(await editSet(test.store, { workoutId: id, setId: first.id, weight: 102.5, reps: 9, seconds: null }, test.clock.now)).toBe('done');
    expect((await read('bench')).today[0].text).toBe('102.5 × 9');
    expect(await deleteSet(test.store, { workoutId: id, setId: first.id }, test.clock.now)).toBe('done');
    // As a second tap on the button does.
    expect(await deleteSet(test.store, { workoutId: id, setId: first.id }, test.clock.now)).toBe('gone');
    expect((await read('bench')).today.map(({ text }) => text)).toEqual(['110 × 8']);
    // A deleted set does not come back by changing it.
    expect(await editSet(test.store, { workoutId: id, setId: first.id, weight: 1, reps: 1, seconds: null }, test.clock.now)).toBe('gone');
    expect(await undoDelete(test.store, { workoutId: id, setId: first.id }, test.clock.now)).toBe('done');
    expect((await read('bench')).today.map(({ text }) => text)).toEqual(['102.5 × 9', '110 × 8']);
  });

  it('does not plan less than the bar after a much lighter set', async () => {
    await earlier('2026-03-02', 'bench', [[135, 8], [95, 10]]);
    await press('bench', { weight: 45, reps: 8 });
    expect((await read('bench')).suggestion).toEqual({ weight: 45, reps: 10 });
  });

  it('knows where minus stops for a set, in the unit it was logged in', async () => {
    await press('bench', { weight: 100, reps: 8 });
    await press('bench', { weight: 50, reps: 8, unit: 'kg' });
    // A set below the bar can still be typed.
    await press('bench', { weight: 15, reps: 8 });
    expect((await read('bench')).today.map(({ least }) => least)).toEqual([45, 20, 45]);
    await machine('m', 'Red Press', gymA, { plates: 1, empty_weight: 30, empty_unit: 'lb' });
    await press('press', { machineId: 'm', weight: 80, reps: 8 });
    expect((await read('press', 'm')).today[0].least).toBe(30);
    await saveExerciseSettings(test.store, { exerciseId: 'press', machineId: 'm', gymId: gymA }, { plates: false });
    expect((await read('press', 'm')).today[0].least).toBe(0);
  });

  it('changes nothing in a workout that is over', async () => {
    await press('bench', { weight: 100, reps: 8 });
    const [{ id: setId }] = await test.store.setsOf(id);
    const late = test.clock.now + 3 * HOUR;
    expect(await editSet(test.store, { workoutId: id, setId, weight: 1, reps: 1, seconds: null }, late)).toBe('closed');
    expect(await deleteSet(test.store, { workoutId: id, setId }, late)).toBe('closed');
    expect((await test.store.setsOf(id))[0]).toMatchObject({ weight: 100, reps: 8 });
  });

  it('does not bring back a set in a workout that is over', async () => {
    await press('bench', { weight: 100, reps: 8 });
    await press('bench', { weight: 110, reps: 8 });
    const [, { id: setId }] = await test.store.setsOf(id);
    await deleteSet(test.store, { workoutId: id, setId }, test.clock.now);
    expect(await undoDelete(test.store, { workoutId: id, setId }, test.clock.now + 3 * HOUR)).toBe('closed');
    expect(await test.store.setsOf(id)).toHaveLength(1);
  });
});

describe('the rest timer', () => {
  const rest = async () => (await readRest(test.store))!;

  it('the timer is right after 40 s away', async () => {
    await press('bench', { weight: 100 });
    expect(await rest()).toMatchObject({ seconds: 90 });
    expect(restLeft(await rest(), test.clock.now)).toBe(90);
    expect(restLeft(await rest(), test.clock.now + 40_000)).toBe(50);
    expect(restLeft(await rest(), test.clock.now + 10 * MINUTE)).toBe(0);
  });

  it('is not stuck after the clock was set back, and follows the last set', async () => {
    await press('bench', { weight: 100 });
    // A small correction of the clock does not end it.
    expect(restLeft(await rest(), test.clock.now - 2000)).toBe(90);
    test.clock.now -= HOUR;
    expect(restLeft(await rest(), test.clock.now)).toBe(0);
    await press('bench', { weight: 100 });
    expect(restLeft(await rest(), test.clock.now + 30_000)).toBe(60);
  });

  it('is just over for a moment only', () => {
    const own = { at: NOW, seconds: 60 };
    expect(isJustOver(own, NOW + 59_000)).toBe(false);
    expect(isJustOver(own, NOW + 60_250)).toBe(true);
    expect(isJustOver(own, NOW + 70_000)).toBe(false);
    expect(isJustOver(own, NOW - HOUR)).toBe(false);
  });

  it('goes on in the next exercise, with the rest of the one that was logged', async () => {
    await test.store.put('exercises', { id: 'fly', rest_seconds: 60 });
    await settings(test.store).set('restSeconds', 120);
    await press('fly', { weight: 20 });
    expect(await rest()).toMatchObject({ seconds: 60 });
    await press('bench', { weight: 100 });
    expect(await rest()).toMatchObject({ seconds: 120 });
  });

  it('there is none before the first set, and after the workout', async () => {
    expect(await readRest(test.store)).toBeNull();
    await press('bench', { weight: 100 });
    await test.store.put('workouts', { id, ended_at: test.clock.now });
    expect(await readRest(test.store)).toBeNull();
  });
});

describe('the best weights', () => {
  it('has a line for each number of reps, with today in it', async () => {
    await earlier('2025-12-22', 'bench', [[135, 3]]);
    await press('bench', { weight: 145, reps: 1 });
    expect((await read('bench')).bests).toEqual({
      kind: 'weight',
      rows: [
        { reps: 1, weight: 145, load: null, date: 'Mar 5', own: true },
        { reps: 2, weight: 135, load: null, date: 'Dec 22, 2025', own: false },
        { reps: 3, weight: 135, load: null, date: 'Dec 22, 2025', own: true },
      ],
    });
  });

  it('the highlighted row in the popup is the reps in the box', async () => {
    await earlier('2026-03-02', 'bench', [[185, 5], [205, 2]]);
    const { bests } = await read('bench');
    expect(bests.kind === 'weight' && bests.rows[markedRow(bests, 4)!].reps).toBe(4);
    expect(markedRow(bests, 6)).toBeNull();
    expect(markedRow(bests, null)).toBeNull();
    expect(markedRow({ kind: 'reps', rows: [{ amount: 4, date: 'Mar 2' }] }, 4)).toBeNull();
  });

  it('without weights, lists the most reps and the longest holds', async () => {
    await earlier('2026-03-01', 'dip', [[0, 8], [0, 12]]);
    await earlier('2026-03-02', 'dip', [[0, 12]]);
    expect((await read('dip')).bests).toEqual({
      kind: 'reps', rows: [{ amount: 12, date: 'Mar 1' }, { amount: 8, date: 'Mar 1' }],
    });
    await earlier('2026-03-02', 'hang', [[0, 0]], { reps: null, seconds: 40 });
    expect((await read('hang')).bests).toEqual({ kind: 'seconds', rows: [{ amount: 40, date: 'Mar 2' }] });
  });
});

describe('the plates', () => {
  it('are for each side, and say when they make less', async () => {
    const { setup } = await read('bench');
    expect(platesFor(setup, 185)).toEqual({ plates: [45, 25], makes: null });
    expect(platesFor(setup, 187)).toEqual({ plates: [45, 25], makes: 185 });
    expect(platesFor(setup, null)).toEqual({ plates: [], makes: null });
    expect(platesFor(setup, 20)).toEqual({ plates: [], makes: null });
    expect(platesFor((await read('fly')).setup, 50)).toBeNull();
  });
});

describe('a barbell', () => {
  it('starts with its bar in the box, until there is a suggestion', async () => {
    await test.store.put('exercises', { id: 'EZ-Bar_Curl', name: 'curl', kind: 'barbell', everywhere: 1, primary_muscles: '["biceps"]' });
    expect(await read('bench')).toMatchObject({ suggestion: null, startWeight: 45 });
    expect((await read('EZ-Bar_Curl')).startWeight).toBe(20);
    await settings(test.store).set('unit', 'kg');
    expect((await read('bench')).startWeight).toBe(20);
    await settings(test.store).set('unit', 'lb');
    await earlier('2026-03-02', 'bench', [[135, 8]]);
    expect(await read('bench')).toMatchObject({ suggestion: { weight: 135 }, startWeight: 135 });
  });

  it('is suggested a weight that its bar can make, and sets that were logged stay', async () => {
    await test.store.put('exercises', {
      id: 'EZ-Bar_Curl', name: 'curl', kind: 'barbell', everywhere: 1, primary_muscles: '["biceps"]', bar_weight: 22, bar_unit: 'lb',
    });
    await earlier('2026-03-02', 'EZ-Bar_Curl', [[50, 12]]);
    const view = await read('EZ-Bar_Curl');
    expect(view).toMatchObject({ suggestion: { weight: 57 }, startWeight: 57, rows: [{ last: '50 × 12', hint: '7 lb more' }] });
    expect(platesFor(view.setup, 57)).toMatchObject({ makes: null });
    await press('EZ-Bar_Curl', { weight: 50, reps: 8 });
    expect(await read('EZ-Bar_Curl')).toMatchObject({ suggestion: { weight: 52, reps: 8 }, today: [{ text: '50 × 8' }] });
    // The same with the plates off, but not without a bar.
    await test.store.put('exercises', { id: 'EZ-Bar_Curl', plates: 0 });
    expect((await read('EZ-Bar_Curl')).suggestion).toMatchObject({ weight: 52 });
    await earlier('2026-03-02', 'fly', [[23, 8]]);
    expect((await read('fly')).suggestion).toMatchObject({ weight: 23 });
  });

  it('goes up by a small step when it has one', async () => {
    await test.store.put('exercises', { id: 'bench', step: 2.5, step_unit: 'lb' });
    await earlier('2026-03-02', 'bench', [[100, 12]]);
    expect(await read('bench')).toMatchObject({ suggestion: { weight: 102.5 } });
  });

  it('others start empty, or at 0 with only the body', async () => {
    await machine('m', 'Red Press');
    expect([(await read('fly')).startWeight, (await read('press', 'm')).startWeight, (await read('dip')).startWeight]).toEqual([null, null, 0]);
  });

  it('is never suggested below the bar, also without plates to show', async () => {
    await test.store.put('exercises', { id: 'bench', plates: 0 });
    await earlier('2025-10-01', 'bench', [[55, 8]]);
    const { setup, suggestion } = await read('bench');
    expect(setup).toMatchObject({ plates: false, emptyWeight: 45 });
    expect(suggestion).toMatchObject({ weight: 45 });
    expect(platesFor(setup, 135)).toBeNull();
  });
});

describe('holds on machines', () => {
  const hold = { reps: null, weight: 0 };

  it('have their own records, suggestions and bests, and the Workout screen agrees', async () => {
    await test.store.put('exercises', { id: 'press', measure: 'time' });
    await machine('m', 'Red Press');
    await machine('n', 'Blue Press');
    await earlier('2026-03-01', 'press', [[0, 0]], { ...hold, seconds: 30, machineId: 'm' });
    await earlier('2026-03-02', 'press', [[0, 0]], { ...hold, seconds: 60, machineId: 'n' });
    expect((await read('press', 'm')).suggestion).toEqual({ seconds: 35 });
    await press('press', { ...hold, machineId: 'm', seconds: 40 });
    await press('press', { ...hold, machineId: 'n', seconds: 50 });
    const { done } = (await readWorkout(test.store, id, test.clock.now, ZONE))!;
    const records = done.map(({ machineId, sets }) => [machineId, sets.map(({ record }) => record)]);
    expect(records).toEqual([['m', [true]], ['n', [false]]]);
    for (const [machineId, marks] of records) {
      expect((await read('press', machineId as string)).today.map(({ record }) => record)).toEqual(marks);
    }
    expect((await read('press', 'm')).bests).toMatchObject({ rows: [{ amount: 40 }, { amount: 30 }] });
  });

  it('start empty on a machine that is not added yet', async () => {
    await test.store.put('exercises', { id: 'press', measure: 'time' });
    await machine('n', 'Blue Press');
    await earlier('2026-03-02', 'press', [[0, 0]], { ...hold, seconds: 60, machineId: 'n' });
    expect(await read('press', UNNAMED)).toMatchObject({ suggestion: null, rows: [{ last: null }] });
  });
});

describe('machines', () => {
  it('shows its name, with the note of the machine', async () => {
    await machine('m', 'Iso Press', gymA, { note: 'Seat 4' });
    expect(await read('press', 'm')).toMatchObject({ title: 'Iso Press', type: 'Press', note: 'Seat 4', canPick: false });
  });

  it('goes on with the one used last, and offers the others', async () => {
    await machine('a', 'Red Press');
    await machine('b', 'Blue Press');
    expect(await read('press')).toMatchObject({ machineId: null, mustPick: true, canPick: true });
    await earlier('2026-03-02', 'press', [[50, 8]], { machineId: 'a' });
    const view = await read('press');
    expect(view).toMatchObject({ machineId: 'a', mustPick: false, canPick: true });
    expect(view.machines.map(({ id: key, name }) => [key, name])).toEqual([
      ['b', 'Blue Press'], ['a', 'Red Press'], [UNNAMED, 'Another machine'],
    ]);
  });

  it('another machine gets sets of its own', async () => {
    await machine('a', 'Red Press');
    await press('press', { machineId: 'a', weight: 50 });
    await press('press', { machineId: UNNAMED, weight: 70 });
    expect((await read('press', 'a')).today.map(({ text }) => text)).toEqual(['50 × 1']);
    expect((await read('press', UNNAMED)).today.map(({ text }) => text)).toEqual(['70 × 1']);
  });

  it('another machine is a new one, also after the first was attached to an old one', async () => {
    await oldMachine('fn-m-1', 'Chest Fly');
    const logged = await press('press', { weight: 50, reps: 1 });
    if (typeof logged === 'string') throw new Error(logged);
    await attachOld(test.store, { setId: logged.id, oldId: 'fn-m-1' });
    await press('press', { machineId: UNNAMED, weight: 70, reps: 1 });
    expect((await read('press', 'fn-m-1')).today.map(({ text }) => text)).toEqual(['50 × 1']);
    expect((await read('press', UNNAMED)).today.map(({ text }) => text)).toEqual(['70 × 1']);
  });

  it('attaching old history keeps its name', async () => {
    await oldMachine('fn-m-1', 'Chest Fly', [[70, 12], [90, 8]]);
    const logged = await press('press', { weight: 70, reps: 12 });
    if (typeof logged === 'string') throw new Error(logged);
    expect(logged.old).toEqual([{ id: 'fn-m-1', name: 'Chest Fly', last: ['Last time Feb 27', '90 lb, 8 reps'] }]);
    await attachOld(test.store, { setId: logged.id, oldId: 'fn-m-1' });
    const view = await read('press');
    expect(view).toMatchObject({ title: 'Chest Fly', machineId: 'fn-m-1', next: 2, suggestion: { weight: 90, reps: 9 } });
    expect(view.today).toHaveLength(1);
    // It is asked only once.
    expect(await press('press')).toMatchObject({ old: [] });
  });

  // Version 4 made one beside an imported one.
  describe('one that a setting made before the first set', () => {
    const set = async (changes: ExerciseChanges, machineId?: string) => {
      if (machineId === undefined) await machine(`um|press|${gymA}`, null);
      return (await saveExerciseSettings(test.store, { exerciseId: 'press', machineId: machineId ?? `um|press|${gymA}`, gymId: gymA }, changes)).machineId!;
    };
    const offered = async (machineId: string | null, more: Partial<NextSet> = {}) => {
      const logged = await press('press', { machineId, weight: 50, reps: 5, ...more });
      if (typeof logged === 'string') throw new Error(logged);
      return { setId: logged.id, old: logged.old.map((one) => one.id) };
    };
    beforeEach(() => oldMachine('fn-m-1', 'Chest Fly'));

    it('is asked about after that set, once', async () => {
      const made = await set({ note: 'Seat 4' });
      expect((await offered(made)).old).toEqual(['fn-m-1']);
      expect((await offered(made)).old).toEqual([]);
    });

    it('is asked about when it was named, and when it was not picked', async () => {
      await set({ name: 'Red Press' });
      expect((await offered(null)).old).toEqual(['fn-m-1']);
    });

    it('is not asked about when it was picked as another one', async () => {
      const made = await set({ note: 'Seat 4' }, UNNAMED);
      expect((await offered(made)).old).toEqual([]);
    });

    it('gives its settings to the old one', async () => {
      const made = await set({ name: 'Red Press', note: 'Seat 4', unit: 'kg', step: 1.25, plates: true, emptyWeight: 20 });
      const { setId } = await offered(made);
      await attachOld(test.store, { setId, oldId: 'fn-m-1', earlierIncluded: true });
      expect(await read('press', made)).toMatchObject({
        machineId: 'fn-m-1', title: 'Red Press', note: 'Seat 4', setup: { unit: 'kg', step: 1.25, plates: true, emptyWeight: 20 },
      });
    });

    it('leaves what was not set as it was on the old one', async () => {
      await test.store.put('machines', { id: 'fn-m-1', note: 'Pin 3', step: 10, step_unit: 'lb', plates: 0 });
      const made = await set({ plates: true });
      const { setId } = await offered(made);
      await attachOld(test.store, { setId, oldId: 'fn-m-1' });
      expect(await read('press', made)).toMatchObject({
        title: 'Chest Fly', note: 'Pin 3', setup: { unit: 'lb', step: 10, plates: true },
      });
    });

    it('gives them to the one that the old one counts as', async () => {
      await machine('fn-m-2', 'Pec Deck', null);
      await test.store.mergeMachines('fn-m-1', 'fn-m-2');
      const { setId } = await offered(await set({ note: 'Seat 4' }));
      await attachOld(test.store, { setId, oldId: 'fn-m-1' });
      expect(await read('press', 'fn-m-1')).toMatchObject({ machineId: 'fn-m-2', title: 'Pec Deck', note: 'Seat 4' });
    });
  });

  describe('the only imported one, set before the first set here', () => {
    const of = () => ({ exerciseId: 'press', machineId: null, gymId: gymA });
    const set = (changes: ExerciseChanges) => saveExerciseSettings(test.store, of(), changes);
    const logged = async (more: Partial<NextSet> = {}) => {
      const result = await press('press', more);
      if (typeof result === 'string') throw new Error(result);
      return { setId: result.id, old: result.old.map((one) => one.id) };
    };
    const machines = () => test.store.list<Record<string, unknown>>('machines');
    const all = { note: 'Seat 4', unit: 'kg', step: 1.25, plates: true, emptyWeight: 20, earlierIncluded: true } as const;
    beforeEach(() => oldMachine('fn-m-1', 'Chest Fly', [[70, 12]]));

    it('shows what was set, also after the page was left, and not its history', async () => {
      for (const changes of [{ rest: 60 }, all]) expect((await set(changes)).machineId).toBeNull();
      expect(await readExerciseSettings(test.store, of())).toMatchObject({ note: 'Seat 4', unit: 'kg', step: 1.25, plates: true, emptyWeight: 20, machineSets: 1 });
      expect(await read('press')).toMatchObject({
        machineId: null, note: 'Seat 4', setup: { unit: 'kg', step: 1.25, plates: true, emptyWeight: 20 }, rows: [{ last: null }], mustPickToSet: false,
      });
      // Another machine has none of it.
      expect(await read('press', UNNAMED)).toMatchObject({ machineId: null, note: null, setup: { unit: 'lb', plates: false } });
      expect(await machines()).toHaveLength(1);
    });

    it('is asked about after that set, and Yes makes it one with the setting, without a second question', async () => {
      await set(all);
      const { setId, old } = await logged({ weight: 40, reps: 8 });
      expect(old).toEqual(['fn-m-1']);
      expect(await attachOld(test.store, { setId, oldId: 'fn-m-1' })).toMatchObject({ machineId: 'fn-m-1', undo: { added: null } });
      const view = await read('press');
      expect(view).toMatchObject({ machineId: 'fn-m-1', note: 'Seat 4', setup: { unit: 'kg', step: 1.25, plates: true, emptyWeight: 20 } });
      expect(view.today.map(({ text, unit }) => [text, unit])).toEqual([['40 × 8', 'kg']]);
      expect(await test.store.history({ exerciseId: 'press', machineId: 'fn-m-1' }, 'lb')).toHaveLength(2);
    });

    it('stays apart after No, and the new one goes on with the same settings', async () => {
      await set(all);
      const { setId } = await logged({ weight: 40, reps: 8 });
      const view = await read('press');
      expect(view).toMatchObject({ note: null, setup: { unit: 'kg', step: 1.25, plates: true, emptyWeight: 20 }, rows: [{ last: null }] });
      expect(view.machineId).not.toBe('fn-m-1');
      expect(view.today.map(({ id: key, text, unit }) => [key, text, unit])).toEqual([[setId, '40 × 8', 'kg']]);
      expect((await read('press', 'fn-m-1')).today).toEqual([]);
      const weights = async (machineId: string) => (await test.store.history({ exerciseId: 'press', machineId }, 'kg')).map(({ sets }) => sets.length);
      expect([await weights('fn-m-1'), await weights(view.machineId!)]).toEqual([[1], [1]]);
      expect((await machines()).find((one) => one.id === view.machineId)).toMatchObject({ name: null, model: null, brand: null, note: null });
      expect((await logged({ weight: 40, reps: 8 })).old).toEqual([]);
    });

    it('gives nothing to the new one when nothing was set on it', async () => {
      await set({ note: 'Seat 4' });
      expect((await logged()).old).toEqual(['fn-m-1']);
      const { machineId } = await read('press');
      expect((await machines()).find((one) => one.id === machineId)).toMatchObject({ unit: null, step: null, step_unit: null, plates: null, empty_weight: null });
    });

    it('moves with its settings to another gym, and leaves nothing at the first', async () => {
      await set(all);
      await logged({ weight: 40, reps: 8 });
      const gymB = await test.store.put('gyms', { name: 'Gym B' });
      await test.store.moveWorkout(id, gymB);
      expect(await read('press')).toMatchObject({ gymId: gymB, setup: { unit: 'kg', step: 1.25, plates: true, emptyWeight: 20 }, today: [{ text: '40 × 8' }] });
      expect(await test.store.machinesAt('press', gymA)).toEqual([]);
    });

    it('is not asked about once it was switched on here, and is after it was switched off again', async () => {
      const gymB = await test.store.put('gyms', { name: 'Gym B' });
      for (const gymIds of [[gymA], [gymB], [gymA, gymB]]) {
        const before = newBefore(null);
        let machineId: string | null = null;
        for (const gymId of gymIds) ({ machineId } = await switchPlace(test.store, { ...of(), machineId }, gymId, true, before));
        expect(machineId).toBe('fn-m-1');
        for (const gymId of gymIds) ({ machineId } = await switchPlace(test.store, { ...of(), machineId }, gymId, false, before));
        expect(machineId).toBeNull();
      }
      // One that was picked stays.
      const picked = newBefore('fn-m-1');
      await switchPlace(test.store, { ...of(), machineId: 'fn-m-1' }, gymB, true, picked);
      expect(await switchPlace(test.store, { ...of(), machineId: 'fn-m-1' }, gymB, false, picked)).toMatchObject({ machineId: 'fn-m-1' });
      const setHere = await logged();
      expect(setHere.old).toEqual(['fn-m-1']);
      await test.store.remove('sets', setHere.setId);
      await test.store.remove('machines', (await read('press')).machineId!);
      const { machineId } = await switchPlace(test.store, of(), gymA, true, newBefore(null));
      expect((await logged({ machineId })).old).toEqual([]);
    });

    it('can be left for another one from the title, when it was picked', async () => {
      expect(await read('press', 'fn-m-1')).toMatchObject({ canPick: true, machines: [{ id: 'fn-m-1' }, { id: UNNAMED }] });
    });
  });

  it('has to be picked before a setting when it is not clear which one is meant', async () => {
    const shown = async (picked: string | null = null) => {
      const { mustPickToSet, machines } = (await read('press', picked))!;
      return [mustPickToSet, machines.map(({ name, detail }) => [name, detail])];
    };
    expect((await shown())[0]).toBe(false);
    await oldMachine('fn-m-1', 'Chest Fly');
    expect((await shown())[0]).toBe(false);
    const gymB = await test.store.put('gyms', { name: 'Gym B' });
    await machine('there', 'Blue Press', gymB);
    const all = [['Chest Fly', 'Imported'], ['Blue Press', 'At Gym B'], ['Another machine', 'Not added yet']];
    expect(await shown()).toEqual([true, all]);
    for (const picked of ['fn-m-1', 'there', UNNAMED]) expect(await shown(picked)).toEqual([false, all]);
    expect((await read('press', 'there'))!.same).toMatchObject({ gym: 'Gym B' });
    // A set needs no answer first.
    expect((await read('press'))!.mustPick).toBe(false);
    await test.store.put('workouts', { id, gym_id: null });
    expect(await shown()).toEqual([true, all]);
    await test.store.remove('machines', 'fn-m-1');
    expect((await shown())[0]).toBe(true);
  });

  it('asks about old ones only for a machine that nobody chose', async () => {
    await oldMachine('fn-m-1', 'Chest Fly');
    const asks = async (machineId: string) => {
      const logged = await press('press', { machineId, weight: 50, reps: 5 });
      return typeof logged !== 'string' && logged.old.length > 0;
    };
    // On the list of this gym, added there by name.
    await machine('listed', 'Red Press');
    expect(await asks('listed')).toBe(false);
    // The old one itself, without sets.
    await machine('fn-m-2', 'Pec Deck', null);
    expect(await asks('fn-m-2')).toBe(false);
    // Said to be another one than that of the other gym.
    const gymB = await addGym(test.store, 'Gym B', NOW);
    await machine('there', 'Blue Press', gymB);
    expect(await asks(await answerSame(test.store, { machineId: 'there', gymId: gymA, same: false }))).toBe(false);
  });

  it('attaches a set only once', async () => {
    await oldMachine('fn-m-1', 'Chest Fly');
    await machine('fn-m-2', 'Pec Deck', null);
    const logged = await press('press', { weight: 50, reps: 1 });
    if (typeof logged === 'string') throw new Error(logged);
    const answers = ['fn-m-1', 'fn-m-1', 'fn-m-2'].map((oldId) => attachOld(test.store, { setId: logged.id, oldId }));
    expect(await Promise.all(answers)).toMatchObject([{ machineId: 'fn-m-1' }, { machineId: 'fn-m-1' }, { machineId: 'fn-m-1' }]);
    expect((await read('press', 'fn-m-2')).today).toHaveLength(0);
    expect((await read('press', 'fn-m-1')).today).toHaveLength(1);
  });

  it('does not ask about old machines again after another one was logged', async () => {
    await oldMachine('fn-m-1', 'Chest Fly');
    await press('press');
    expect(await press('press')).toMatchObject({ old: [] });
    // It can still be picked.
    expect((await read('press')).machines.map(({ id: key, detail }) => [key, detail])).toContainEqual(['fn-m-1', 'Imported']);
  });

  it('tells machines of one name apart in the list to pick from', async () => {
    await machine('m', 'Red Press');
    await machine('n', 'red press');
    await machine('o', 'Blue Press');
    const gymB = await test.store.put('gyms', { name: 'Gym B' });
    await test.store.put('machine_gyms', { machine_id: 'n', gym_id: gymB });
    await machine('fn-m-1', 'Red Press', null);
    await earlier('2026-03-01', 'press', [[100, 10]], { machineId: 'n' });
    expect((await read('press')).machines.map(({ id: key, detail }) => [key, detail])).toEqual([
      ['o', null], ['n', 'At Gym B, last time 100 lb, 10 reps'], ['m', 'No sets yet'], ['fn-m-1', 'Imported, no sets yet'],
      [UNNAMED, 'Not added yet'],
    ]);
  });

  describe('after an answer about old machines', () => {
    beforeEach(() => oldMachine('fn-m-1', 'Chest Fly'));
    const first = async () => {
      const logged = await press('press', { weight: 50, reps: 5 });
      if (typeof logged === 'string') throw new Error(logged);
      expect(logged.old).toHaveLength(1);
      return logged.id;
    };

    it('does not ask again when the only set was deleted', async () => {
      const setId = await first();
      await deleteSet(test.store, { workoutId: id, setId }, test.clock.now);
      expect(await press('press', { weight: 50, reps: 5 })).toMatchObject({ old: [] });
    });

    it('does not ask again when the machine was taken out of the gym', async () => {
      const setId = await first();
      await deleteSet(test.store, { workoutId: id, setId }, test.clock.now);
      await test.store.hideAt('press', `um|press|${gymA}`, gymA);
      expect(await press('press', { weight: 50, reps: 5 })).toMatchObject({ old: [] });
    });

    it.each(['set', 'setting'])('another machine is a new one, not the one taken out: %s', async (way) => {
      await first();
      await test.store.hideAt('press', `um|press|${gymA}`, gymA);
      const of = { exerciseId: 'press', machineId: UNNAMED, gymId: gymA };
      const picked = way === 'set' ? UNNAMED : (await saveExerciseSettings(test.store, of, { note: 'Seat 2' })).machineId!;
      expect(await press('press', { machineId: picked, weight: 70, reps: 5 })).toMatchObject({ old: [] });
      const here = await test.store.machinesAt('press', gymA);
      expect(here).toHaveLength(1);
      expect(here[0].id).not.toBe(`um|press|${gymA}`);
      expect((await read('press', here[0].id)).today.map(({ text }) => text)).toEqual(['70 × 5']);
    });
  });

  it('without a gym, logs on one machine and asks about old ones', async () => {
    await test.store.put('workouts', { id, gym_id: null });
    await oldMachine('fn-m-1', 'Chest Fly');
    expect(await read('press')).toMatchObject({ machineId: null, mustPick: false });
    expect(await press('press', { weight: 50 })).toMatchObject({ old: [{ id: 'fn-m-1' }] });
    expect((await read('press')).today).toHaveLength(1);
    await press('press', { weight: 50 });
    expect(await test.store.list('machines')).toHaveLength(2);
  });

  describe('one that is at another gym', () => {
    let gymB: string;

    beforeEach(async () => {
      gymB = await addGym(test.store, 'Gym B', NOW);
      await chooseGym(test.store, gymA, NOW);
      await machine('m', 'Leg Thing', gymB, { unit: 'kg', plates: 1, note: 'Seat 4' });
      await earlier('2026-03-02', 'press', [[40, 10]], { machineId: 'm', unit: 'kg' }, gymB);
    });

    it('asks whether it is the same', async () => {
      expect((await read('press', 'm')).same).toEqual({
        machineId: 'm', name: 'Leg Thing', gym: 'Gym B', last: ['Last time at Gym B', '40 kg, 10 reps'],
      });
    });

    it('the same one goes on with its numbers and is not asked about again', async () => {
      expect(await answerSame(test.store, { machineId: 'm', gymId: gymA, same: true })).toBe('m');
      expect(await read('press', 'm')).toMatchObject({ same: null, suggestion: { weight: 40, reps: 11 } });
    });

    it.each([[false, false], [false, true], [true, true], [true, false]])('answers only once: %s, then %s', async (first, second) => {
      const of = { machineId: 'm', gymId: gymA };
      const answers = [first, second].map((same) => answerSame(test.store, { ...of, same }));
      const [one, two] = await Promise.all(answers);
      expect(two).toBe(one);
      expect(await test.store.list('machines')).toHaveLength(first ? 1 : 2);
      expect(await test.store.machinesAt('press', gymA)).toHaveLength(1);
      // Opened again from the other gym's list, it goes on with the answer.
      expect(await read('press', 'm')).toMatchObject({ machineId: one, same: null });
      await press('press', { machineId: 'm', weight: 50 });
      expect((await read('press', one)).today).toHaveLength(1);
    });

    it('a different one can be taken out of the gym and asked about again', async () => {
      const other = await answerSame(test.store, { machineId: 'm', gymId: gymA, same: false });
      await test.store.hideAt('press', other, gymA);
      expect((await read('press', 'm')).same).not.toBeNull();
      expect(await answerSame(test.store, { machineId: 'm', gymId: gymA, same: false })).toBe(other);
    });

    it('a different one has the same name and settings, and starts with a guess', async () => {
      const other = await answerSame(test.store, { machineId: 'm', gymId: gymA, same: false });
      expect(other).not.toBe('m');
      expect(await read('press', other)).toMatchObject({
        same: null, title: 'Leg Thing', type: 'Press, at Gym A', note: null, setup: { unit: 'kg', plates: true },
        suggestion: { weight: 32.5, reps: 10 }, reason: 'A guess from another machine',
      });
    });
  });
});

it('takes a machine that was made while it was reading', async () => {
  await machine('m', 'Red Press');
  const late = { ...test.store, machineNames: async () => new Map() };
  const view = await readExercise(late, { exerciseId: 'press', machineId: null, workoutId: id }, NOW, ZONE);
  expect(view).toMatchObject({ machineId: 'm', same: null });
  await test.store.put('workouts', { id, gym_id: null });
  await press('press', { weight: 50 });
  expect(await readExercise(late, { exerciseId: 'press', machineId: null, workoutId: id }, NOW, ZONE)).not.toBeNull();
});

it('shows nothing for a workout that is over', async () => {
  await test.store.put('workouts', { id, ended_at: NOW });
  expect(await read('bench')).toBeNull();
});
