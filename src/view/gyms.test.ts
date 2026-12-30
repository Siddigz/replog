import { beforeEach, describe, expect, it } from 'vitest';
import { addGym, bringBackGym, chooseGym, deleteGym, renameGym } from './gyms';
import { readHome, startWorkout } from './home';
import { Refused } from './refused';
import { addSet, at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { readWorkout } from './workout';

const NOW = at('2026-03-05 18:00');

let test: TestStore;
const home = () => readHome(test.store, NOW, ZONE);

beforeEach(async () => {
  test = await openTestStore(NOW);
});

it('has no gym at first', async () => {
  expect(await home()).toMatchObject({ gyms: [], gymId: null });
});

it('chooses a gym that was just added', async () => {
  await addGym(test.store, 'Gym A', NOW);
  const id = await addGym(test.store, '  Gym B ', NOW);
  const { gyms, gymId } = await home();
  expect(gyms.map(({ name }) => name)).toEqual(['Gym A', 'Gym B']);
  expect(gymId).toBe(id);
});

it('saving twice quickly gives one gym', async () => {
  const [first, second] = await Promise.all([addGym(test.store, 'Gym A', NOW), addGym(test.store, 'gym a', NOW)]);
  expect(second).toBe(first);
  expect((await home()).gyms).toHaveLength(1);
});

it('refuses a gym without a name', async () => {
  await expect(addGym(test.store, '  ', NOW)).rejects.toThrow('name');
});

it('keeps the chosen gym', async () => {
  const id = await addGym(test.store, 'Gym A', NOW);
  await addGym(test.store, 'Gym B', NOW);
  await chooseGym(test.store, id, NOW);
  expect((await home()).gymId).toBe(id);
});

it('goes to another gym when the chosen one is deleted', async () => {
  const id = await addGym(test.store, 'Gym A', NOW);
  await test.store.remove('gyms', await addGym(test.store, 'Gym B', NOW));
  expect((await home()).gymId).toBe(id);
});

it('a workout in progress moves to the gym that is chosen', async () => {
  const workoutId = await startWorkout(test.store, NOW, ZONE);
  const id = await addGym(test.store, 'Gym A', NOW);
  expect(await test.store.get('workouts', workoutId)).toMatchObject({ gym_id: id });
});

it.each([true, false])('a gym tapped by mistake leaves nothing behind (a gym at the start: %s)', async (atGym) => {
  const { store } = test;
  await store.put('exercises', { id: 'press', name: 'Press', kind: 'machine' });
  if (atGym) await addGym(store, 'Gym A', NOW);
  const workoutId = await startWorkout(store, NOW, ZONE);
  const log = () => store.logSet({
    workoutId, exerciseId: 'press', machineId: null, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
  });
  await log();
  const id = await addGym(store, 'Gym B', NOW);
  await log();
  const machines = await store.machinesAt('press', id);
  expect(machines).toHaveLength(1);
  expect((await store.history({ exerciseId: 'press', machineId: machines[0].id }, 'lb'))[0].sets).toHaveLength(2);
  for (const other of [(await home()).gyms[0].id, null]) {
    if (other !== id) expect(await store.machinesAt('press', other)).toEqual([]);
  }
});

it('a workout that was left open keeps its gym', async () => {
  const first = await addGym(test.store, 'Gym A', NOW);
  const workoutId = await startWorkout(test.store, at('2026-03-05 10:00'), ZONE);
  await addSet(test.store, workoutId, at('2026-03-05 10:30'));
  await addGym(test.store, 'Gym B', NOW);
  expect(await test.store.get('workouts', workoutId)).toMatchObject({ gym_id: first, ended_at: at('2026-03-05 10:30') });
});

describe('renaming and deleting', () => {
  let gymA: string;
  let gymB: string;
  beforeEach(async () => {
    gymA = await addGym(test.store, 'Gym A', NOW);
    gymB = await addGym(test.store, 'Gym B', NOW);
  });

  it('gets a new name', async () => {
    await renameGym(test.store, gymA, '  Gym C ');
    expect((await home()).gyms.map(({ name }) => name)).toEqual(['Gym C', 'Gym B']);
    await renameGym(test.store, gymA, 'gym c');
    expect((await home()).gyms.map(({ name }) => name)).toEqual(['gym c', 'Gym B']);
  });

  it('refuses an empty name and one that another gym has', async () => {
    await expect(renameGym(test.store, gymA, ' ')).rejects.toThrow(Refused);
    await expect(renameGym(test.store, gymA, 'gym b')).rejects.toThrow('already');
    await deleteGym(test.store, gymB);
    await renameGym(test.store, gymA, 'Gym B');
    await expect(renameGym(test.store, gymB, 'Gym D')).rejects.toThrow('deleted');
  });

  it('a deleted gym keeps its workouts and machines, and Undo brings it back', async () => {
    await test.store.put('exercises', { id: 'press', name: 'Press', kind: 'machine', everywhere: 0 });
    await test.store.put('machines', { id: 'm', exercise_id: 'press', name: 'Red Press' });
    await test.store.put('machine_gyms', { machine_id: 'm', gym_id: gymB });
    const time = at('2026-03-02 18:00');
    const workoutId = await test.store.put('workouts', { gym_id: gymB, date: '2026-03-02', started_at: time, ended_at: time });
    await addSet(test.store, workoutId, time);
    await deleteGym(test.store, gymB);
    await deleteGym(test.store, gymB);
    expect(await home()).toMatchObject({ gyms: [{ name: 'Gym A' }], gymId: gymA, daysSince: 3 });
    expect((await test.store.machinesAt('press', null)).map(({ id }) => id)).toEqual(['m']);
    await bringBackGym(test.store, gymB);
    expect(await home()).toMatchObject({ gyms: [{ name: 'Gym A' }, { name: 'Gym B' }], gymId: gymB });
    expect((await test.store.machinesAt('press', gymB)).map(({ id }) => id)).toEqual(['m']);
  });

  it('a workout in progress there goes on, and can be moved', async () => {
    const workoutId = await startWorkout(test.store, NOW, ZONE);
    await addSet(test.store, workoutId, NOW);
    await deleteGym(test.store, gymB);
    expect(await readWorkout(test.store, workoutId, NOW, ZONE)).toMatchObject({ gymName: null, done: [{ sets: [{ weight: 100 }] }] });
    await test.store.logSet({
      workoutId, exerciseId: 'bench', machineId: null, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
    });
    await chooseGym(test.store, gymA, NOW);
    expect(await readWorkout(test.store, workoutId, NOW, ZONE)).toMatchObject({ gymName: 'Gym A', done: [{ sets: [{}, {}] }] });
  });

  it('the only gym can go, and a new one can have its name', async () => {
    await deleteGym(test.store, gymA);
    await deleteGym(test.store, gymB);
    expect(await home()).toMatchObject({ gyms: [], gymId: null });
    const again = await addGym(test.store, 'Gym A', NOW);
    expect(again).not.toBe(gymA);
    expect(await home()).toMatchObject({ gyms: [{ name: 'Gym A' }], gymId: again });
  });
});
