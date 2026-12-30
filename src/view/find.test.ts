import { beforeEach, describe, expect, it } from 'vitest';
import type { Muscle } from '../core/types';
import { find, nothingText, readPlace, searchKey } from './find';
import type { Found, Query } from './find';
import { addGym, chooseGym } from './gyms';
import { startWorkout } from './home';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';

const NOW = at('2026-03-05 18:00');

let test: TestStore;
let gymA: string;
let gymB: string;

const look = (query: Partial<Query> = {}) =>
  find(test.store, { text: '', muscle: null, gymId: gymA, onlyHere: true, ...query }, test.clock.now, ZONE);
const titles = (found: Found[]) => found.map(({ title }) => title);

const exercise = (id: string, name: string, kind: string, primary: Muscle[], secondary: Muscle[] = [], more = {}) =>
  test.store.put('exercises', {
    id, name, kind, everywhere: kind === 'machine' || kind === 'cable' ? 0 : 1,
    primary_muscles: JSON.stringify(primary), secondary_muscles: JSON.stringify(secondary), ...more,
  });

async function machine(id: string, name: string | null, gymId: string | null, exerciseId = 'press'): Promise<void> {
  await test.store.put('machines', { id, exercise_id: exerciseId, name });
  if (gymId === null) return;
  await test.store.put('machine_gyms', { machine_id: id, gym_id: gymId });
  await test.store.put('exercise_gyms', { exercise_id: exerciseId, gym_id: gymId, available: 1 });
}

async function done(date: string, exerciseId: string, machineId: string | null = null): Promise<void> {
  const time = at(`${date} 18:00`);
  const workoutId = await test.store.put('workouts', { date, started_at: time, ended_at: time });
  await test.store.put('sets', {
    workout_id: workoutId, exercise_id: exerciseId, machine_id: machineId, position: 0, weight: 50, unit: 'lb', reps: 8, logged_at: time,
  });
}

beforeEach(async () => {
  test = await openTestStore(NOW);
  await exercise('bench', 'Barbell Bench Press', 'barbell', ['chest'], ['triceps'], { common: 1 });
  await exercise('dip', 'Dip', 'bodyweight', ['triceps'], ['chest'], { common: 3 });
  await exercise('press', 'Chest Press', 'machine', ['chest'], ['triceps'], { common: 2 });
  await exercise('pushdown', 'Triceps Pushdown', 'cable', ['triceps'], [], { common: 4 });
  gymB = await addGym(test.store, 'Gym B', NOW);
  gymA = await addGym(test.store, 'Gym A', NOW);
});

describe('searching', () => {
  it('iso lateral finds Iso-Lateral', async () => {
    await machine('iso', 'Iso-Lateral Press', gymA);
    for (const text of ['iso lateral', 'ISOLATERAL', 'iso-lat', '  Iso  Lateral ']) {
      expect(titles((await look({ text })).main)).toEqual(['Iso-Lateral Press']);
    }
  });

  it('a machine name finds its exercise', async () => {
    await machine('red', 'Red Giant', gymA);
    expect((await look({ text: 'giant' })).main).toEqual([
      { exerciseId: 'press', machineId: 'red', title: 'Red Giant', detail: 'Chest Press', daysAgo: null },
    ]);
    // And the other way round.
    expect(titles((await look({ text: 'chest press' })).main)).toEqual(['Red Giant']);
  });

  it('ignores accents, on either side', async () => {
    await machine('dev', 'Développé Machine', gymA);
    expect(titles((await look({ text: 'developpe' })).main)).toEqual(['Développé Machine']);
    expect(titles((await look({ text: 'díp' })).main)).toEqual(['Dip']);
  });

  it.each(['', '   ', '-', ' - – '])('takes "%s" as no search', async (text) => {
    expect(searchKey(text)).toBe('');
    const { main, little, elsewhere } = await look({ text });
    expect([titles(main), little, elsewhere]).toEqual([['Barbell Bench Press', 'Dip'], [], []]);
  });

  it('keeps to the muscle that is chosen', async () => {
    const { main, little } = await look({ text: 'p', muscle: 'triceps' });
    expect(titles(main)).toEqual(['Dip']);
    expect(titles(little)).toEqual(['Barbell Bench Press']);
  });

  it('finds nothing for a name that is not there', async () => {
    expect(await look({ text: 'zzz' })).toEqual({ main: [], little: [], elsewhere: [] });
  });
});

describe('a muscle', () => {
  it('lists what mostly works it, then what works it a little', async () => {
    await machine('iso', 'Iso Press', gymA);
    const { main, little, elsewhere } = await look({ muscle: 'triceps', onlyHere: false });
    expect(main.map(({ title, detail }) => [title, detail])).toEqual([['Dip', 'Body weight'], ['Triceps Pushdown', 'Cable']]);
    expect(little.map(({ title, detail }) => [title, detail])).toEqual([
      ['Barbell Bench Press', 'Mostly chest'], ['Iso Press', 'Chest Press, mostly chest'],
    ]);
    expect(elsewhere).toEqual([]);
  });

  it('is not listed twice when an exercise names it twice', async () => {
    await exercise('odd', 'Odd', 'dumbbell', ['neck'], ['neck']);
    const { main, little } = await look({ muscle: 'neck' });
    expect([titles(main), little]).toEqual([['Odd'], []]);
  });

  it('says when each was done last, the latest first, by machine', async () => {
    await machine('iso', 'Iso Press', gymA);
    await machine('red', 'Red Press', gymA);
    await done('2026-03-01', 'press', 'iso');
    await done('2026-03-04', 'bench');
    const { main } = await look({ muscle: 'chest' });
    expect(main.map(({ title, daysAgo }) => [title, daysAgo])).toEqual([
      ['Barbell Bench Press', 1], ['Iso Press', 4], ['Red Press', null],
    ]);
  });
});

describe('the switch', () => {
  it('the switch hides what is not here', async () => {
    await machine('iso', 'Iso Press', gymB);
    expect(titles((await look({ muscle: 'chest' })).main)).toEqual(['Barbell Bench Press']);
    expect((await look({ muscle: 'chest' })).elsewhere).toEqual([]);
    // One of another gym, and the exercise itself for a machine of this one.
    expect(titles((await look({ muscle: 'chest', onlyHere: false })).main)).toEqual(['Barbell Bench Press', 'Chest Press', 'Iso Press']);
  });

  it('a search lists matches from elsewhere last', async () => {
    await machine('iso', 'Iso Press', gymB);
    const { main, elsewhere } = await look({ text: 'press' });
    expect(titles(main)).toEqual(['Barbell Bench Press']);
    expect(titles(elsewhere)).toEqual(['Chest Press', 'Iso Press']);
    expect((await look({ text: 'press', onlyHere: false })).elsewhere).toEqual([]);
  });

  it('a hidden exercise shows only with the switch off', async () => {
    await test.store.hideAt('bench', null, gymA);
    expect(titles((await look({ muscle: 'chest' })).main)).toEqual([]);
    expect(titles((await look({ muscle: 'chest', onlyHere: false })).main)).toContain('Barbell Bench Press');
    expect(titles((await look({ text: 'bench' })).elsewhere)).toEqual(['Barbell Bench Press']);
  });

  it('a hidden machine is listed as elsewhere', async () => {
    await machine('iso', 'Iso Press', gymA);
    await machine('red', 'Red Press', gymA);
    await test.store.hideAt('press', 'iso', gymA);
    const { main, elsewhere } = await look({ text: 'press' });
    expect(titles(main)).toEqual(['Barbell Bench Press', 'Red Press']);
    expect(titles(elsewhere)).toEqual(['Iso Press']);
  });

  it('without a gym everything is listed', async () => {
    await machine('iso', 'Iso Press', gymB);
    await machine('old', 'Old Pushdown', null, 'pushdown');
    const { main, elsewhere } = await look({ gymId: null });
    expect(titles(main)).toEqual(['Barbell Bench Press', 'Iso Press', 'Dip', 'Old Pushdown']);
    expect(elsewhere).toEqual([]);
  });
});

describe('machines', () => {
  it('that were merged are one, under the name that counts', async () => {
    await machine('a', 'First Name', gymA);
    await machine('b', 'Second Name', gymB);
    await done('2026-03-03', 'press', 'a');
    await test.store.mergeMachines('a', 'b');
    expect((await look({ text: 'name' })).main).toEqual([
      { exerciseId: 'press', machineId: 'b', title: 'Second Name', detail: 'Chest Press', daysAgo: 2 },
    ]);
    expect(await look({ text: 'first' })).toEqual({ main: [], little: [], elsewhere: [] });
  });

  it('that were deleted are gone, and the exercise takes their place', async () => {
    await machine('iso', 'Iso Press', gymA);
    await test.store.remove('machines', 'iso');
    expect(await look({ text: 'iso' })).toEqual({ main: [], little: [], elsewhere: [] });
    expect((await look({ text: 'chest press' })).main).toMatchObject([{ title: 'Chest Press', machineId: null }]);
  });

  it('with one name at two gyms are both listed, each with its gym', async () => {
    await machine('a', 'Iso Press', gymA);
    await machine('b', 'Iso Press', gymB);
    const { main, elsewhere } = await look({ text: 'iso' });
    expect(main).toMatchObject([{ machineId: 'a', detail: 'Chest Press, at Gym A' }]);
    expect(elsewhere).toMatchObject([{ machineId: 'b', detail: 'Chest Press, at Gym B' }]);
    expect((await look({ text: 'iso', muscle: 'triceps' })).little).toMatchObject([
      { detail: 'Chest Press, at Gym A, mostly chest' },
    ]);
  });

  it('without a name are listed as their exercise, once', async () => {
    await machine('here', null, gymA);
    await machine('there', null, gymB);
    expect((await look({ text: 'chest press', onlyHere: false })).main).toMatchObject([{ title: 'Chest Press', machineId: 'here' }]);
  });
});

it('a deleted exercise is not listed, nor are its machines', async () => {
  await machine('iso', 'Iso Press', gymA);
  await test.store.remove('exercises', 'press');
  expect(await look({ text: 'iso' })).toEqual({ main: [], little: [], elsewhere: [] });
});

it('goes by the gym of the workout in progress, or else by the chosen one', async () => {
  expect(await readPlace(test.store)).toEqual({ gym: { id: gymA, name: 'Gym A' }, hasGyms: true });
  await startWorkout(test.store, NOW, ZONE);
  await chooseGym(test.store, gymB, NOW);
  expect(await readPlace(test.store)).toEqual({ gym: { id: gymB, name: 'Gym B' }, hasGyms: true });
  await test.store.remove('gyms', gymA);
  await test.store.remove('gyms', gymB);
  expect(await readPlace(test.store)).toEqual({ gym: null, hasGyms: false });
});

it('says what was not found', () => {
  const one: Found = { exerciseId: 'dip', machineId: null, title: 'Dip', detail: '', daysAgo: null };
  const none = { main: [], little: [], elsewhere: [] };
  const say = (text: string, muscle: Muscle | null, here: string | null, found = {}) =>
    nothingText({ text, muscle }, here, { ...none, ...found });
  expect(say('', 'neck', 'Gym A', { main: [one] })).toBeNull();
  expect(say('', 'neck', 'Gym A', { little: [one] })).toBe('Nothing at Gym A is mostly for neck yet.');
  expect(say('', 'neck', 'Gym A')).toBe('Nothing at Gym A is for neck yet.');
  expect(say('', null, 'Gym A')).toBe('Nothing at Gym A yet.');
  expect(say(' squat ', 'neck', 'Gym A')).toBe('Nothing for neck is called “squat”.');
  expect(say('squat', null, null)).toBe('Nothing is called “squat”.');
  expect(say('squat', null, 'Gym A', { elsewhere: [one] })).toBe('Nothing at Gym A is called “squat” yet.');
  expect(say('squat', 'neck', null, { little: [one] })).toBe('Nothing mostly for neck is called “squat”.');
});
