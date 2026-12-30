import { beforeEach, expect, it } from 'vitest';
import { bodyWeightStart, saveBodyWeight, weightIn } from './bodyWeight';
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
  expect(await bodyWeightStart(test.store)).toEqual({ last: null, unit: 'lb' });
});

it('starts at the last weight, in the unit of the app', async () => {
  await save(80, 'kg');
  // Added later, but measured earlier.
  await test.store.put('body_weights', { date: '2026-03-01', value: 170, unit: 'lb' });
  expect(await bodyWeightStart(test.store)).toEqual({ last: { value: 80, unit: 'kg' }, unit: 'lb' });
  await settings(test.store).set('unit', 'kg');
  expect((await bodyWeightStart(test.store)).unit).toBe('kg');
});

it('has its own unit once that is chosen, which leaves the weights lifted alone', async () => {
  const { get, set } = settings(test.store);
  await set('bodyUnit', 'kg');
  expect(await bodyWeightStart(test.store)).toEqual({ last: null, unit: 'kg' });
  expect(await get('unit')).toBe('lb');
  await set('unit', 'kg');
  await set('bodyUnit', 'lb');
  expect((await bodyWeightStart(test.store)).unit).toBe('lb');
});

it('a weight keeps the unit it was saved in', async () => {
  await save(170, 'lb', at('2026-03-04 07:00'));
  await settings(test.store).set('bodyUnit', 'kg');
  await save(77.5, 'kg');
  expect(await test.store.list('body_weights')).toMatchObject([{ value: 170, unit: 'lb' }, { value: 77.5, unit: 'kg' }]);
});

it('converts to the other unit, and back to the very number it was', () => {
  const typed = { value: 173.25, unit: 'lb' } as const;
  expect(weightIn(typed, 'kg')).toBe(78.6);
  expect(weightIn(typed, 'lb')).toBe(173.25);
  expect(weightIn({ value: 80, unit: 'kg' }, 'lb')).toBe(176.4);
  expect(weightIn(null, 'kg')).toBeNull();
});

it('takes the later of two on one day', async () => {
  await test.store.put('body_weights', { date: '2026-03-05', measured_at: at('2026-03-05 20:00'), value: 171, unit: 'lb' });
  await test.store.put('body_weights', { date: '2026-03-05', measured_at: at('2026-03-05 08:00'), value: 170, unit: 'lb' });
  expect((await bodyWeightStart(test.store)).last?.value).toBe(171);
});

it('saving again on the same day replaces the first', async () => {
  await Promise.all([save(170, 'lb'), save(171, 'lb')]);
  expect(await test.store.list('body_weights')).toMatchObject([{ date: '2026-03-05', value: 171, unit: 'lb' }]);
  await save(172, 'lb', at('2026-03-06 07:00'));
  expect(await test.store.list('body_weights')).toHaveLength(2);
});
