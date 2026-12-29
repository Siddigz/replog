import { beforeEach, describe, expect, it } from 'vitest';
import { addGym, chooseGym } from './gyms';
import { readHome, startWorkout } from './home';
import { at, openTestStore, ZONE } from './testStore';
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
  await addGym(test.store, 'Gym A');
  const id = await addGym(test.store, '  Gym B ');
  const { gyms, gymId } = await home();
  expect(gyms.map(({ name }) => name)).toEqual(['Gym A', 'Gym B']);
  expect(gymId).toBe(id);
});

it('saving twice quickly gives one gym', async () => {
  const [first, second] = await Promise.all([addGym(test.store, 'Gym A'), addGym(test.store, 'gym a')]);
  expect(second).toBe(first);
  expect((await home()).gyms).toHaveLength(1);
});

it('refuses a gym without a name', async () => {
  await expect(addGym(test.store, '  ')).rejects.toThrow('name');
});

it('keeps the chosen gym', async () => {
  const id = await addGym(test.store, 'Gym A');
  await addGym(test.store, 'Gym B');
  await chooseGym(test.store, id);
  expect((await home()).gymId).toBe(id);
});

it('goes to another gym when the chosen one is deleted', async () => {
  const id = await addGym(test.store, 'Gym A');
  await test.store.remove('gyms', await addGym(test.store, 'Gym B'));
  expect((await home()).gymId).toBe(id);
});

it('a workout in progress moves to the gym that is chosen', async () => {
  const workoutId = await startWorkout(test.store, null, NOW, ZONE);
  const id = await addGym(test.store, 'Gym A');
  expect(await test.store.get('workouts', workoutId)).toMatchObject({ gym_id: id });
});
