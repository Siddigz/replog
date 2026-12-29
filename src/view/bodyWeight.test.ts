import { beforeEach, expect, it } from 'vitest';
import { bodyWeightStart, saveBodyWeight } from './bodyWeight';
import { settings } from './settings';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';

const NOW = at('2026-03-05 07:00');

let test: TestStore;
const save = (value: number, unit: 'lb' | 'kg', now = NOW) => saveBodyWeight(test.store, { value, unit }, now, ZONE);

beforeEach(async () => {
  test = await openTestStore(NOW);
});

it('starts empty without an earlier weight', async () => {
  expect(await bodyWeightStart(test.store)).toEqual({ value: null, unit: 'lb' });
});

it('the body weight sheet starts at the last value in the chosen unit', async () => {
  await save(80, 'kg');
  // Added later, but measured earlier.
  await test.store.put('body_weights', { date: '2026-03-01', value: 170, unit: 'lb' });
  expect(await bodyWeightStart(test.store)).toEqual({ value: 176.4, unit: 'lb' });
  await settings(test.store).set('unit', 'kg');
  expect(await bodyWeightStart(test.store)).toEqual({ value: 80, unit: 'kg' });
});

it('leaves a value in its own unit as it was typed', async () => {
  await save(173.25, 'lb');
  expect((await bodyWeightStart(test.store)).value).toBe(173.25);
});

it('takes the later of two on one day', async () => {
  await test.store.put('body_weights', { date: '2026-03-05', measured_at: at('2026-03-05 20:00'), value: 171, unit: 'lb' });
  await test.store.put('body_weights', { date: '2026-03-05', measured_at: at('2026-03-05 08:00'), value: 170, unit: 'lb' });
  expect((await bodyWeightStart(test.store)).value).toBe(171);
});

it('saving again on the same day replaces the first', async () => {
  await Promise.all([save(170, 'lb'), save(171, 'lb')]);
  expect(await test.store.list('body_weights')).toMatchObject([{ date: '2026-03-05', value: 171, unit: 'lb' }]);
  await save(172, 'lb', at('2026-03-06 07:00'));
  expect(await test.store.list('body_weights')).toHaveLength(2);
});
