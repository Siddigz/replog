import { beforeEach, describe, expect, it } from 'vitest';
import type { Muscle } from '../core/types';
import { addExercise, readExerciseSettings } from './exerciseSettings';
import { find } from './find';
import { addGym } from './gyms';
import { startWorkout } from './home';
import { UNNAMED } from './machines';
import { bringBackExercise, changeExercise, deleteExercise, greyName, namesToSave, saveNames } from './ownExercise';
import { Refused } from './refused';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { readWorkout } from './workout';

const NOW = at('2026-03-05 18:00');

let test: TestStore;
let sled: string;
let gymA: string;

const titles = async () => (await find(test.store, { text: '', muscles: [], gymId: gymA, onlyHere: true }, NOW, ZONE))
  .main.map(({ title }) => title);
const settings = (exerciseId: string) => readExerciseSettings(test.store, { exerciseId, machineId: null, gymId: gymA });

beforeEach(async () => {
  test = await openTestStore(NOW);
  gymA = await addGym(test.store, 'Gym A', NOW);
  sled = await addExercise(test.store, { name: 'Sled Push', kind: 'other', muscles: ['quadriceps'] }, gymA);
});

it('an added exercise can be renamed, and get other muscles', async () => {
  await changeExercise(test.store, sled, { name: ' Prowler ', muscles: ['quadriceps', 'glutes'] });
  expect(await titles()).toEqual(['Bench', 'Prowler']);
  expect(await settings(sled)).toMatchObject({ exerciseName: 'Prowler', own: true, muscles: ['quadriceps', 'glutes'], sets: 0 });
});

it('needs a name of its own and a muscle', async () => {
  await expect(changeExercise(test.store, sled, { name: ' ' })).rejects.toThrow(Refused);
  await expect(changeExercise(test.store, sled, { muscles: [] })).rejects.toThrow(Refused);
  await test.store.put('exercises', { id: 'other', name: 'Prowler', kind: 'other', everywhere: 1 });
  await expect(changeExercise(test.store, sled, { name: 'prowler' })).rejects.toThrow('already');
  // Its own name in other letters is fine.
  await changeExercise(test.store, sled, { name: 'SLED PUSH' });
  expect(await titles()).toContain('SLED PUSH');
});

it('one of the library keeps its muscles and cannot be deleted', async () => {
  expect(await settings('bench')).toMatchObject({ own: false });
  await expect(changeExercise(test.store, 'bench', { muscles: ['chest'] })).rejects.toThrow();
  await expect(deleteExercise(test.store, 'bench')).rejects.toThrow();
  expect(await titles()).toContain('Bench');
});

it('a deleted one keeps its sets, and Undo brings all of it back', async () => {
  const workoutId = await startWorkout(test.store, NOW, ZONE);
  await test.store.logSet({
    workoutId, exerciseId: sled, machineId: null, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
  });
  expect(await settings(sled)).toMatchObject({ sets: 1 });
  await deleteExercise(test.store, sled);
  await deleteExercise(test.store, sled);
  expect(await titles()).toEqual(['Bench']);
  expect((await readWorkout(test.store, workoutId, NOW, ZONE))!.done).toMatchObject([
    { title: 'Deleted exercise', isDeleted: true, sets: [{ weight: 100 }] },
  ]);
  await bringBackExercise(test.store, sled);
  expect(await titles()).toEqual(['Sled Push', 'Bench']);
  expect((await readWorkout(test.store, workoutId, NOW, ZONE))!.done).toMatchObject([{ title: 'Sled Push', isDeleted: false }]);
});

describe('the names of a machine and its exercise', () => {
  let press: string;
  const names = async (machineId: string) => {
    const { exerciseName, name } = await readExerciseSettings(test.store, { exerciseId: press, machineId, gymId: gymA });
    return [exerciseName, name];
  };
  const save = (machineId: string | null, changes: Parameters<typeof saveNames>[2]) =>
    saveNames(test.store, { exerciseId: press, machineId, gymId: gymA }, changes);

  beforeEach(async () => {
    press = await addExercise(test.store, { name: 'Chest press', kind: 'machine', muscles: ['chest'] }, gymA);
    await test.store.put('machines', { id: 'm', exercise_id: press, name: 'Red one' });
  });

  it('are saved together', async () => {
    expect(await save('m', { name: 'Press', machineName: ' Blue one ' })).toBe('m');
    expect(await names('m')).toEqual(['Press', 'Blue one']);
  });

  it('are saved both or not at all', async () => {
    await test.store.put('exercises', { id: 'other', name: 'Press', kind: 'machine', everywhere: 0 });
    await expect(save('m', { name: 'press', machineName: 'Blue one' })).rejects.toThrow(Refused);
    expect(await names('m')).toEqual(['Chest press', 'Red one']);
  });

  it('a machine keeps its name when that is emptied', async () => {
    await save('m', { name: 'Press', machineName: ' ' });
    expect(await names('m')).toEqual(['Press', 'Red one']);
  });

  it('a machine that is not added yet is added by its name, but not by that of the exercise', async () => {
    expect(await save(null, { name: 'Press', machineName: '' })).toBeNull();
    const added = await save(UNNAMED, { name: 'Press', machineName: 'Blue one' });
    expect(await names(added!)).toEqual(['Press', 'Blue one']);
  });
});

describe('what the sheet with the names saves', () => {
  const BENCH = 'Barbell_Bench_Press_-_Medium_Grip';
  const start = { name: 'Flat bench', muscles: ['chest'] as Muscle[], machineName: 'Red one' };
  const changes = (typed: Partial<typeof start>, id = 'mine', from = start) => namesToSave(id, from, { ...from, ...typed });

  it('is nothing when nothing was changed, also with untidy spaces in what is stored', () => {
    expect(changes({})).toBeNull();
    const untidy = { ...start, name: 'Flat  bench ', machineName: ' Red  one' };
    expect(changes({}, 'mine', untidy)).toBeNull();
    expect(changes({ name: 'Flat bench', machineName: 'Red one ' }, 'mine', untidy)).toBeNull();
  });

  it('is only what was changed', () => {
    expect(changes({ name: ' Press ' })).toEqual({ name: 'Press' });
    expect(changes({ machineName: 'Blue  one' })).toEqual({ machineName: 'Blue one' });
    expect(changes({ muscles: ['chest', 'triceps'] })).toEqual({ muscles: ['chest', 'triceps'] });
  });

  it('is what the grey name says for an emptied one', () => {
    expect([greyName('mine', start.name), greyName(BENCH, start.name)]).toEqual(['Flat bench', 'Barbell Bench Press']);
    expect(changes({ name: ' ' })).toBeNull();
    expect(changes({ name: ' ' }, BENCH)).toEqual({ name: 'Barbell Bench Press' });
    expect(changes({ machineName: '' })).toBeNull();
  });

  it('leaves the muscles when none is chosen', () => {
    expect(changes({ name: 'Press', muscles: [] })).toEqual({ name: 'Press' });
  });
});
