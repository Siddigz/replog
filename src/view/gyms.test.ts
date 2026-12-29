import { beforeEach, expect, it } from 'vitest';
import { addGym, chooseGym } from './gyms';
import { readHome, startWorkout } from './home';
import { addSet, at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';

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
