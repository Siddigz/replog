// An exercise of the library under a name of the owner's: where that shows, and what still goes by RepLog's name.
import { beforeEach, describe, expect, it } from 'vitest';
import type { FitnotesData } from '../data/fitnotes';
import { exportCsv, exportJson, importJson } from '../data/transfer';
import library from '../library/exercises.json';
import { readExercise } from './exercise';
import { addExercise, readExerciseSettings } from './exerciseSettings';
import { find } from './find';
import { addMachine, closestTypes, machineTypes, readGym, readLabelFor } from './gymList';
import { addGym } from './gyms';
import { startWorkout } from './home';
import { bringBackExercise, changeExercise, deleteExercise, nameToOffer } from './ownExercise';
import { readDay, readPast } from './past';
import { Refused } from './refused';
import { importReviewed, nothingYet, readLibrary, reviewOf, searchLibrary } from './review';
import { readStats } from './stats';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { readWorkout } from './workout';

const NOW = at('2026-03-05 18:00');
const BENCH = 'Barbell_Bench_Press_-_Medium_Grip';
const LEGS = 'Leg_Press';

let test: TestStore;
let gymA: string;

const rename = (id: string, name: string) => changeExercise(test.store, id, { name });
const nameOf = async (id: string, { store } = test) => (await store.get<{ name: string }>('exercises', id))!.name;
const settings = (exerciseId: string) => readExerciseSettings(test.store, { exerciseId, machineId: null, gymId: gymA });
const found = async (text: string) => (await find(test.store, { text, muscles: [], gymId: null, onlyHere: false }, NOW, ZONE)).main
  .map(({ exerciseId, title }) => [exerciseId, title]);
const log = (workoutId: string, exerciseId: string, machineId: string | null = null) => test.store.logSet({
  workoutId, exerciseId, machineId, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
});

beforeEach(async () => {
  test = await openTestStore(NOW);
  await test.store.remove('exercises', 'bench');
  await test.store.seedLibrary();
  gymA = await addGym(test.store, 'Gym A', NOW);
});

describe('the name', () => {
  it('can be changed', async () => {
    await rename(BENCH, ' Flat Bench ');
    expect(await settings(BENCH)).toMatchObject({ exerciseName: 'Flat Bench', own: false });
  });

  it.each(['', '  ', '\u200b', ' \u2060\n'])('goes back to RepLog’s when it is emptied: %j', async (empty) => {
    await rename(BENCH, 'Flat Bench');
    await rename(BENCH, empty);
    expect(await settings(BENCH)).toMatchObject({ exerciseName: 'Barbell Bench Press' });
  });

  it('is offered as RepLog has it while something else is typed', () => {
    for (const typed of ['', 'Barbell Bench', 'barbell bench press']) expect(nameToOffer(BENCH, typed)).toBe('Barbell Bench Press');
    for (const typed of ['Barbell Bench Press', ' Barbell  Bench Press ']) expect(nameToOffer(BENCH, typed)).toBeNull();
    expect(nameToOffer('mine', '')).toBeNull();
  });

  it('that did not change is no change, so that corrections still come', async () => {
    const row = () => test.store.get('exercises', BENCH);
    const before = await row();
    test.clock.now += 1000;
    await rename(BENCH, 'Barbell Bench Press ');
    await rename(BENCH, '');
    expect(await row()).toEqual(before);
  });

  it('is not one that another exercise of the kind has, also when it is emptied', async () => {
    await expect(rename(BENCH, 'barbell squat')).rejects.toThrow(Refused);
    await rename(BENCH, 'Flat Bench');
    await rename('Barbell_Squat', 'Barbell Bench Press');
    await expect(rename(BENCH, '')).rejects.toThrow('You already have an exercise called Barbell Bench Press');
    expect(await nameOf(BENCH)).toBe('Flat Bench');
  });

  it('is saved without what cannot be seen, and is taken when it looks the same', async () => {
    await rename(BENCH, ' Flat \u200b  Ben\u00adch\n');
    expect(await nameOf(BENCH)).toBe('Flat Bench');
    await expect(rename('Barbell_Squat', 'flat   bench')).rejects.toThrow(Refused);
    await expect(rename('Barbell_Squat', 'Flat\u200b Bench')).rejects.toThrow(Refused);
    expect(await addExercise(test.store, { name: 'Flat  Bench', kind: 'barbell', muscles: ['chest'] }, gymA)).toBe(BENCH);
    const added = await addExercise(test.store, { name: 'Sled \u200b Push', kind: 'other', muscles: ['chest'] }, gymA);
    expect(await nameOf(added)).toBe('Sled Push');
    await expect(rename(added, '\u200b')).rejects.toThrow('An exercise needs a name');
  });

  it('stays when RepLog corrects the exercise', async () => {
    test.clock.now += 1000;
    await rename(BENCH, 'Flat Bench');
    await test.store.seedLibrary(library.map((one) => (one.id === BENCH ? { ...one, name: 'Corrected', revised: 5 } : one)));
    expect(await nameOf(BENCH)).toBe('Flat Bench');
  });

  it('comes with a backup to another phone', async () => {
    await rename(BENCH, 'Flat Bench');
    const other = await openTestStore(NOW);
    await other.store.seedLibrary();
    await importJson(other.db, await exportJson(test.db));
    expect(await nameOf(BENCH, other)).toBe('Flat Bench');
  });
});

describe('the new name', () => {
  it('is on the old sets, in a workout, in the numbers and in the export', async () => {
    const workoutId = await startWorkout(test.store, NOW, ZONE);
    await log(workoutId, BENCH);
    await rename(BENCH, 'Flat Bench');
    expect((await readWorkout(test.store, workoutId, NOW, ZONE))!.done).toMatchObject([{ title: 'Flat Bench', sets: [{ weight: 100 }] }]);
    expect(await readExercise(test.store, { exerciseId: BENCH, machineId: null, workoutId }, NOW, ZONE)).toMatchObject({ title: 'Flat Bench' });
    expect((await readStats(test.store, { exercise: null }, NOW, ZONE)).exercises).toMatchObject([{ title: 'Flat Bench' }]);
    const csv = await exportCsv(test.db);
    expect(csv).toContain('Flat Bench');
    expect(csv).not.toContain('Barbell Bench Press');
  });

  it('is on past workouts, which are the same otherwise', async () => {
    for (const [day, weight] of [['2026-02-20', 90], ['2026-03-01', 110]] as const) {
      const time = at(`${day} 18:00`);
      const workoutId = await test.store.put('workouts', { date: day, started_at: time, ended_at: time + 60_000 });
      await test.store.put('sets', { workout_id: workoutId, exercise_id: BENCH, position: 0, weight, unit: 'lb', reps: 8, logged_at: time });
    }
    const past = async () => JSON.stringify([
      await readDay(test.store, { date: '2026-03-01' }, NOW, ZONE), await readPast(test.store, { limit: 9 }, NOW, ZONE),
      await readPast(test.store, { limit: 9, of: { exerciseId: BENCH, machineId: null } }, NOW, ZONE),
    ]);
    const before = await past();
    expect(before).toContain('Barbell Bench Press');
    await rename(BENCH, 'Flat Bench');
    expect(await past()).toBe(before.replaceAll('Barbell Bench Press', 'Flat Bench'));
  });

  it('is under the name of a machine', async () => {
    await rename(LEGS, 'Sled');
    await addMachine(test.store, { name: 'Blue One', exerciseId: LEGS, gymId: gymA });
    expect((await readGym(test.store, gymA, { text: '', group: null }))!.yours).toMatchObject([{ title: 'Blue One', type: 'Sled' }]);
  });

  it('is found, and so is RepLog’s', async () => {
    await rename(BENCH, 'Flat Chest Thing');
    expect(await found('flat chest th')).toEqual([[BENCH, 'Flat Chest Thing']]);
    expect(await found('barbell bench press')).toContainEqual([BENCH, 'Flat Chest Thing']);
  });

  it('is found at a gym and among the types of machines, and so is RepLog’s', async () => {
    await rename(LEGS, 'Sled');
    const types = await machineTypes(test.store);
    for (const text of ['sled', 'leg press']) {
      expect((await readGym(test.store, gymA, { text, group: null }))!.others).toContainEqual(expect.objectContaining({ exerciseId: LEGS, title: 'Sled' }));
      expect(closestTypes(types, '', text)).toContainEqual({ id: LEGS, name: 'Sled' });
      expect(closestTypes(types, text, '')[0]).toEqual({ id: LEGS, name: 'Sled' });
    }
  });

  it('does not keep a label from being read', async () => {
    await rename(LEGS, 'Sled');
    const label = readLabelFor([{ text: 'LEG PRESS', left: 0, right: 100, y: 10, height: 20 }], await machineTypes(test.store));
    expect(label).toMatchObject({ name: 'Leg Press' });
    expect(label!.types[0]).toEqual({ id: LEGS, name: 'Sled' });
  });
});

describe('adding an exercise', () => {
  const add = (name: string) => addExercise(test.store, { name, kind: 'barbell', muscles: ['chest'] }, gymA);

  it('under either name gives the one that is there', async () => {
    await rename(BENCH, 'Flat Bench');
    expect(await add('flat bench')).toBe(BENCH);
    expect(await add('Barbell bench press')).toBe(BENCH);
  });

  it('prefers the one that has the name now', async () => {
    await rename(BENCH, 'Flat Bench');
    await rename('Barbell_Squat', 'Barbell Bench Press');
    expect(await add('Barbell Bench Press')).toBe('Barbell_Squat');
  });
});

it('two with one name both stay in sight', async () => {
  const id = await addExercise(test.store, { name: 'Flat Bench', kind: 'barbell', muscles: ['chest'] }, gymA);
  await deleteExercise(test.store, id);
  await rename(BENCH, 'Flat Bench');
  await bringBackExercise(test.store, id);
  expect((await found('flat bench')).map(([one]) => one).sort()).toEqual([BENCH, id].sort());
  // Either can still get another one.
  await rename(BENCH, 'Bench');
  expect(await nameOf(id)).toBe('Flat Bench');
});

describe('an import', () => {
  const set = (id: number, exerciseId: number) => ({ id, exerciseId, date: '2026-03-02', weightLb: 100, reps: 10, seconds: null });
  const data: FitnotesData = {
    exercises: [
      { id: 1, name: 'barbell bench presses', measure: 'reps', sets: 1 }, { id: 2, name: 'Front Pulldown', measure: 'reps', sets: 1 },
      { id: 3, name: 'Leg Press', measure: 'reps', sets: 1 },
    ],
    sets: [set(1, 1), set(2, 2), set(3, 3)], bodyWeights: [],
  };
  const PULLDOWN = 'Wide-Grip_Lat_Pulldown';
  const answers = { ...nothingYet, othersRight: true };
  const bring = async () => importReviewed(test.db, data, await readLibrary(test.store), answers, ZONE);
  const becomes = async () => reviewOf(data, await readLibrary(test.store), nothingYet, '2026-03-05').map((row) => [row.becomes, row.isUnsure]);

  it('uses RepLog’s names, not those of the other app', async () => {
    await bring();
    expect(await Promise.all([BENCH, PULLDOWN, LEGS].map((id) => nameOf(id)))).toEqual(['Barbell Bench Press', 'Lat Pulldown', 'Leg Press']);
    expect((await test.store.list<{ custom: number }>('exercises')).filter(({ custom }) => custom === 1)).toEqual([]);
  });

  it('finds the same exercises after they were renamed, and keeps the new names', async () => {
    const before = await becomes();
    expect(before.map(([one]) => one)).toEqual([BENCH, PULLDOWN, LEGS].map((exerciseId) => ({ to: 'library', exerciseId })));
    expect((await bring()).sets).toBe(3);
    await rename(BENCH, 'Flat');
    await rename(PULLDOWN, 'Pull');
    await rename(LEGS, 'Sled');
    // A name that is now the same as one in the file changes nothing either.
    await rename('Barbell_Squat', 'Barbell Bench Press');
    expect(await becomes()).toEqual(before);
    expect(await bring()).toMatchObject({ sets: 0, there: 3, differing: 0 });
    expect(await Promise.all([BENCH, PULLDOWN, LEGS].map((id) => nameOf(id)))).toEqual(['Flat', 'Pull', 'Sled']);
  });

  it('can be told to use one by either name', async () => {
    await rename(LEGS, 'Sled');
    const all = await readLibrary(test.store);
    for (const text of ['sled', 'leg press']) {
      expect(searchLibrary(all, { name: 'Odd', measure: 'reps' }, text)).toContainEqual(expect.objectContaining({ id: LEGS, name: 'Sled' }));
      expect(searchLibrary(all, { name: text, measure: 'reps' }, '')[0]).toMatchObject({ id: LEGS });
    }
  });
});
