import { beforeEach, expect, it } from 'vitest';
import type { Store } from '../data/store';
import { settings } from './settings';
import { openTestStore } from './testStore';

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

it('refuses to save a value that makes no sense', async () => {
  await expect(settings(store).set('weeklyGoal', 8)).rejects.toThrow('weeklyGoal');
});
