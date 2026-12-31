import { beforeEach, describe, expect, it } from 'vitest';
import type { Store } from '../data/store';
import { notYetSaved, settings } from './settings';
import { addSet, openTestStore } from './testStore';

let store: Store;

beforeEach(async () => {
  ({ store } = await openTestStore(1000));
});

it('starts with the defaults', async () => {
  const { get } = settings(store);
  expect([await get('unit'), await get('restSeconds'), await get('weeklyGoal'), await get('daysOff'), await get('remind'),
    await get('fixedMinute'), await get('gymId'), await get('bodyUnit')]).toEqual(['lb', 90, 3, 3, true, null, null, null]);
});

it('keeps what is set, also null', async () => {
  const { get, set } = settings(store);
  await set('unit', 'kg');
  await set('fixedMinute', 600);
  expect([await get('unit'), await get('fixedMinute')]).toEqual(['kg', 600]);
  await set('fixedMinute', null);
  expect(await get('fixedMinute')).toBeNull();
});

it('uses the default for a value that makes no sense, such as from an edited backup', async () => {
  await store.put('settings', { id: 'unit', value: '"stone"' });
  await store.put('settings', { id: 'weeklyGoal', value: '0' });
  await store.put('settings', { id: 'restSeconds', value: null });
  const { get } = settings(store);
  expect([await get('unit'), await get('weeklyGoal'), await get('restSeconds')]).toEqual(['lb', 3, 90]);
});

it('days off is at least 1', async () => {
  const { get, set } = settings(store);
  for (const daysOff of [0, -1, 1.5]) await expect(set('daysOff', daysOff)).rejects.toThrow('daysOff');
  await store.put('settings', { id: 'daysOff', value: '0' });
  expect(await get('daysOff')).toBe(3);
  await set('daysOff', 1);
  expect(await get('daysOff')).toBe(1);
});

it('changing the unit changes no stored set', async () => {
  const workoutId = await store.put('workouts', { date: '2026-03-02', started_at: 1 });
  await addSet(store, workoutId, 2);
  const before = await store.list('sets');
  await settings(store).set('unit', 'kg');
  expect(await store.list('sets')).toEqual(before);
  expect((await store.history({ exerciseId: 'bench', machineId: null }, 'kg'))[0].sets[0].weight).toBeCloseTo(45.4, 1);
  await settings(store).set('unit', 'lb');
  expect((await store.history({ exerciseId: 'bench', machineId: null }, 'lb'))[0].sets[0].weight).toBe(100);
});

it('refuses to save a value that makes no sense', async () => {
  await expect(settings(store).set('weeklyGoal', 8)).rejects.toThrow('weeklyGoal');
});

describe('what a screen shows before it is saved', () => {
  it('goes once the same is saved, so that a later change from elsewhere shows', () => {
    expect(notYetSaved({ weeklyGoal: 5 }, { weeklyGoal: 5, unit: 'lb' })).toEqual({});
  });

  it('stays while an earlier press is saved', () => {
    const changed = { weeklyGoal: 5 };
    expect(notYetSaved(changed, { weeklyGoal: 4, unit: 'lb' })).toBe(changed);
    expect(notYetSaved({ weeklyGoal: 5, unit: 'kg' }, { weeklyGoal: 5, unit: 'lb' })).toEqual({ unit: 'kg' });
  });
});
