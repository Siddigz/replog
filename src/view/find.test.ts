import { beforeEach, describe, expect, it } from 'vitest';
import type { Muscle } from '../core/types';
import { find, headings, nothingText, readPlace, searchKey } from './find';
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
  find(test.store, { text: '', muscles: [], gymId: gymA, onlyHere: true, ...query }, test.clock.now, ZONE);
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
    const { main, little } = await look({ text: 'p', muscles: ['triceps'] });
    expect(titles(main)).toEqual(['Dip']);
    expect(titles(little)).toEqual(['Barbell Bench Press']);
  });

  it('finds nothing for a name that is not there', async () => {
    expect(await look({ text: 'zzz' })).toEqual({ main: [], little: [], elsewhere: [], isHomeEmpty: false });
  });
});

describe('a muscle', () => {
  it('lists what mostly works it, then what works it a little', async () => {
    await machine('iso', 'Iso Press', gymA);
    const { main, little, elsewhere } = await look({ muscles: ['triceps'], onlyHere: false });
    expect(main.map(({ title, detail }) => [title, detail])).toEqual([['Dip', 'Body weight'], ['Triceps Pushdown', 'Cable']]);
    expect(little.map(({ title, detail }) => [title, detail])).toEqual([
      ['Barbell Bench Press', 'Mostly chest'], ['Iso Press', 'Chest Press, mostly chest'],
    ]);
    expect(elsewhere).toEqual([]);
  });

  it('is not listed twice when an exercise names it twice', async () => {
    await exercise('odd', 'Odd', 'dumbbell', ['neck'], ['neck']);
    const { main, little } = await look({ muscles: ['neck'] });
    expect([titles(main), little]).toEqual([['Odd'], []]);
  });

  it('says when each was done last, the latest first, by machine', async () => {
    await machine('iso', 'Iso Press', gymA);
    await machine('red', 'Red Press', gymA);
    await done('2026-03-01', 'press', 'iso');
    await done('2026-03-04', 'bench');
    const { main } = await look({ muscles: ['chest'] });
    expect(main.map(({ title, daysAgo }) => [title, daysAgo])).toEqual([
      ['Barbell Bench Press', 1], ['Iso Press', 4], ['Red Press', null],
    ]);
  });
});

describe('several muscles', () => {
  const both: Muscle[] = ['chest', 'triceps'];

  beforeEach(async () => {
    await exercise('close', 'Close-Grip Press', 'barbell', ['triceps', 'chest'], ['shoulders'], { common: 9 });
    await exercise('raise', 'Lateral Raise', 'dumbbell', ['shoulders'], [], { common: 5 });
    await exercise('throw', 'Throw', 'other', ['lats'], ['chest', 'triceps'], { common: 1 });
  });

  it('lists what works all of them, first what mainly works the most of them', async () => {
    await done('2026-03-04', 'throw');
    const { main, little, elsewhere } = await look({ muscles: both });
    expect(main.map(({ title, detail }) => [title, detail])).toEqual([
      ['Close-Grip Press', 'Barbell'], ['Barbell Bench Press', 'Mostly chest'], ['Dip', 'Mostly triceps'], ['Throw', 'Mostly lats'],
    ]);
    expect([little, elsewhere]).toEqual([[], []]);
  });

  it('that mainly work as many, the last done comes first', async () => {
    await done('2026-03-04', 'dip');
    expect(titles((await look({ muscles: both })).main).slice(0, 3)).toEqual(['Close-Grip Press', 'Dip', 'Barbell Bench Press']);
  });

  it('does the same in any order, and for one chosen twice', async () => {
    const wanted = await look({ muscles: both });
    expect(await look({ muscles: ['triceps', 'chest'] })).toEqual(wanted);
    expect(await look({ muscles: ['chest', 'triceps', 'chest'] })).toEqual(wanted);
    expect(await look({ muscles: ['triceps', 'triceps'] })).toEqual(await look({ muscles: ['triceps'] }));
  });

  it('one that names a muscle twice does not work two', async () => {
    await exercise('odd', 'Odd', 'dumbbell', ['chest'], ['chest']);
    expect(titles((await look({ muscles: both })).main)).not.toContain('Odd');
  });

  it('three', async () => {
    const { main, little } = await look({ muscles: ['shoulders', 'chest', 'triceps'] });
    expect([titles(main), little]).toEqual([['Close-Grip Press'], []]);
  });

  it('when nothing works all, lists what works some, the most first', async () => {
    const { main, little, elsewhere } = await look({ muscles: ['chest', 'triceps', 'neck'] });
    expect([main, elsewhere]).toEqual([[], []]);
    // Then what mainly works more of them.
    expect(titles(little)).toEqual(['Close-Grip Press', 'Barbell Bench Press', 'Dip', 'Throw']);
    expect(titles((await look({ muscles: ['shoulders', 'neck'] })).little)).toEqual(['Lateral Raise', 'Close-Grip Press']);
    expect(await look({ muscles: ['neck', 'calves'] })).toEqual({ main: [], little: [], elsewhere: [], isHomeEmpty: false });
  });

  it('go together with the switch', async () => {
    await machine('iso', 'Iso Press', gymB);
    expect(titles((await look({ muscles: both })).main)).not.toContain('Iso Press');
    expect(titles((await look({ muscles: both, onlyHere: false })).main)).toContain('Iso Press');
    // What works all of them at another gym only does not count here.
    await exercise('neck', 'Neck Machine', 'machine', ['neck'], ['shoulders']);
    await machine('n', 'Neck Thing', gymB, 'neck');
    const here = await look({ muscles: ['shoulders', 'neck'] });
    expect([here.main, titles(here.little)]).toEqual([[], ['Lateral Raise', 'Close-Grip Press']]);
    const all = await look({ muscles: ['shoulders', 'neck'], onlyHere: false });
    expect([titles(all.main), all.little]).toEqual([['Neck Machine', 'Neck Thing'], []]);
  });

  it('go together with a search, where other gyms come last', async () => {
    await machine('iso', 'Iso Press', gymB);
    await exercise('fly', 'Press Fly', 'dumbbell', ['chest']);
    const { main, little, elsewhere } = await look({ text: 'press', muscles: both });
    expect(titles(main)).toEqual(['Close-Grip Press', 'Barbell Bench Press']);
    expect(little).toEqual([]);
    expect(titles(elsewhere)).toEqual(['Chest Press', 'Iso Press']);
    // Those that work only some are left out there too, unless nothing works all.
    await machine('push', 'Push Machine', gymB, 'pushdown');
    expect(titles((await look({ text: 'push', muscles: both })).elsewhere)).toEqual(['Push Machine', 'Triceps Pushdown']);
    const some = await look({ text: 'fly', muscles: both });
    expect([some.main, titles(some.little), some.elsewhere]).toEqual([[], ['Press Fly'], []]);
  });

  it('are named by the headings, in the order they were chosen', () => {
    const say = (muscles: Muscle[], text = '', isFound = true) => headings({ text, muscles }, isFound);
    expect(say([])).toEqual({ main: 'All exercises', little: '' });
    expect(say([], 'dip').main).toBe('Found');
    expect(say([], 'dip', false).main).toBe('Nothing found');
    expect(say(['triceps'])).toEqual({ main: 'Mostly triceps', little: 'Also a little triceps' });
    expect(say(both)).toEqual({ main: 'Chest and triceps', little: 'Chest or triceps' });
    expect(say(['lats', 'neck', 'chest'], 'dip')).toEqual({ main: 'Lats, neck and chest', little: 'Lats, neck or chest' });
  });
});

describe('a group', () => {
  beforeEach(async () => {
    await exercise('curl', 'Curl', 'dumbbell', ['biceps'], ['forearms'], { common: 5 });
    await exercise('carry', 'Carry', 'dumbbell', ['forearms', 'biceps'], ['traps'], { common: 6 });
    await exercise('row', 'Row', 'dumbbell', ['lats'], ['biceps', 'forearms'], { common: 7 });
  });

  it('is any of its muscles, and each says which it mostly works', async () => {
    const { main, little } = await look({ muscles: ['Arms'] });
    expect(main.map(({ title, detail }) => [title, detail])).toEqual([
      ['Dip', 'Mostly triceps'], ['Curl', 'Mostly biceps'], ['Carry', 'Mostly forearms and biceps'],
    ]);
    expect(titles(little)).toEqual(['Barbell Bench Press', 'Row']);
  });

  it('with a muscle, is what works both', async () => {
    const { main, little } = await look({ muscles: ['chest', 'Arms'] });
    expect([titles(main), little]).toEqual([['Barbell Bench Press', 'Dip'], []]);
    expect(await look({ muscles: ['Arms', 'chest'] })).toEqual(await look({ muscles: ['chest', 'Arms'] }));
  });

  it('counts once, however many of its muscles an exercise works', async () => {
    await exercise('pull', 'Pull', 'dumbbell', ['lats', 'biceps'], [], { common: 9 });
    expect(titles((await look({ muscles: ['Arms', 'lats'] })).main)).toEqual(['Pull', 'Row']);
  });

  it('is named by the headings and by what was not found', async () => {
    expect(headings({ text: '', muscles: ['Core'] }, true)).toEqual({ main: 'Core', little: 'Also a little for core' });
    expect(headings({ text: '', muscles: ['chest', 'Arms'] }, true).main).toBe('Chest and arms');
    const none = await look({ muscles: ['Core'] });
    expect(nothingText({ text: '', muscles: ['Core'] }, 'Gym A', none)).toBe('Nothing at Gym A is for core yet.');
  });
});

describe('the switch', () => {
  it('the switch hides what is not here', async () => {
    await machine('iso', 'Iso Press', gymB);
    expect(titles((await look({ muscles: ['chest'] })).main)).toEqual(['Barbell Bench Press']);
    expect((await look({ muscles: ['chest'] })).elsewhere).toEqual([]);
    // One of another gym, and the exercise itself for a machine of this one.
    expect(titles((await look({ muscles: ['chest'], onlyHere: false })).main)).toEqual(['Barbell Bench Press', 'Chest Press', 'Iso Press']);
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
    expect(titles((await look({ muscles: ['chest'] })).main)).toEqual([]);
    expect(titles((await look({ muscles: ['chest'], onlyHere: false })).main)).toContain('Barbell Bench Press');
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
    expect(await look({ text: 'first' })).toEqual({ main: [], little: [], elsewhere: [], isHomeEmpty: false });
  });

  it('that were deleted are gone, and the exercise takes their place', async () => {
    await machine('iso', 'Iso Press', gymA);
    await test.store.remove('machines', 'iso');
    expect(await look({ text: 'iso' })).toEqual({ main: [], little: [], elsewhere: [], isHomeEmpty: false });
    expect((await look({ text: 'chest press' })).main).toMatchObject([{ title: 'Chest Press', machineId: null }]);
  });

  it('with one name at two gyms are both listed, each with its gym', async () => {
    await machine('a', 'Iso Press', gymA);
    await machine('b', 'Iso Press', gymB);
    const { main, elsewhere } = await look({ text: 'iso' });
    expect(main).toMatchObject([{ machineId: 'a', detail: 'Chest Press, at Gym A' }]);
    expect(elsewhere).toMatchObject([{ machineId: 'b', detail: 'Chest Press, at Gym B' }]);
    expect((await look({ text: 'iso', muscles: ['triceps'] })).little).toMatchObject([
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
  expect(await look({ text: 'iso' })).toEqual({ main: [], little: [], elsewhere: [], isHomeEmpty: false });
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
  const none = { main: [], little: [], elsewhere: [], isHomeEmpty: false };
  const say = (text: string, muscles: Muscle[], here: string | null, found = {}) =>
    nothingText({ text, muscles }, here, { ...none, ...found });
  expect(say('', ['neck'], 'Gym A', { main: [one] })).toBeNull();
  expect(say('', ['neck'], 'Gym A', { little: [one] })).toBe('Nothing at Gym A is mostly for neck yet.');
  expect(say('', ['neck'], 'Gym A')).toBe('Nothing at Gym A is for neck yet.');
  expect(say('', [], 'Gym A')).toBe('Nothing at Gym A yet.');
  expect(say(' squat ', ['neck'], 'Gym A')).toBe('Nothing for neck is called “squat”.');
  expect(say('squat', [], null)).toBe('Nothing is called “squat”.');
  expect(say('squat', [], 'Gym A', { elsewhere: [one] })).toBe('Nothing at Gym A is called “squat” yet.');
  expect(say('squat', ['neck'], null, { little: [one] })).toBe('Nothing mostly for neck is called “squat”.');

  const two: Muscle[] = ['neck', 'chest'];
  expect(say('', two, 'Gym A', { main: [one] })).toBeNull();
  expect(say('', two, 'Gym A', { little: [one] })).toBe('Nothing at Gym A works both.');
  expect(say('', [...two, 'lats'], null, { little: [one] })).toBe('Nothing works all of them.');
  expect(say('', two, 'Gym A')).toBe('Nothing at Gym A works any of them.');
  expect(say('dip', two, 'Gym A', { little: [one] })).toBe('Nothing that works both is called “dip”.');
  expect(say('dip', two, 'Gym A', { little: [one], elsewhere: [one] })).toBe('Nothing at Gym A that works both is called “dip”.');
  expect(say('dip', two, 'Gym A', { elsewhere: [one] })).toBe('Nothing at Gym A that works both is called “dip”.');
  expect(say('dip', two, 'Gym A')).toBe('Nothing that works any of them is called “dip”.');
  expect(say('dip', ['neck', 'neck'], null, { little: [one] })).toBe('Nothing mostly for neck is called “dip”.');
});
