import { beforeEach, expect, it } from 'vitest';
import { addExercise, readExerciseSettings } from './exerciseSettings';
import { find } from './find';
import { addGym } from './gyms';
import { startWorkout } from './home';
import { bringBackExercise, changeExercise, deleteExercise } from './ownExercise';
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
