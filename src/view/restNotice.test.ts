import { beforeEach, describe, expect, it } from 'vitest';
import { startWorkout } from './home';
import { deleteSet, undoDelete } from './logging';
import { readRest } from './rest';
import type { Rest } from './rest';
import { nextText, restOrder } from './restNotice';
import { settings } from './settings';
import { ZONE, addSet, at, openTestStore } from './testStore';
import type { TestStore } from './testStore';
import { endWorkout } from './workout';

const NOW = at('2026-03-06 18:00');
const rest: Rest = { setId: 's1', at: NOW, seconds: 90, workoutId: 'w', exerciseId: 'bench', machineId: null };
const order = (changes: Partial<Parameters<typeof restOrder>[0]> = {}) =>
  restOrder({ rest, next: '', isHolding: false, now: NOW + 10_000, ...changes });

describe('what the phone is told about the rest', () => {
  it('is what is left and the next set', () => {
    expect(order({ next: 'Next: 135 lb × 8' })).toEqual({ start: { key: `s1 ${NOW} 90`, ms: 80_000, title: 'Rest', text: 'Next: 135 lb × 8' } });
  });

  it('has one key for one rest, and another for another length', () => {
    const key = (changes = {}) => (order(changes) as { start: { key: string } }).start.key;
    expect(key({ now: NOW + 20_000 })).toBe(key());
    expect(key({ rest: { ...rest, seconds: 120 } })).not.toBe(key());
  });

  it('stops everything without a rest and while a hold is timed', () => {
    expect(order({ rest: null })).toEqual({ stopAllBut: null });
    expect(order({ isHolding: true })).toEqual({ stopAllBut: null });
    expect(order({ isHolding: false, now: NOW + 40_000 })).toMatchObject({ start: { ms: 50_000 } });
  });

  it('leaves the end to the phone, but stops the rest of a deleted set', () => {
    expect(order({ now: NOW + 90_000 })).toEqual({ stopAllBut: `s1 ${NOW} 90` });
    expect(order({ rest: { ...rest, seconds: 0 }, now: NOW })).toEqual({ stopAllBut: `s1 ${NOW} 0` });
  });

  it('never rests longer than set, and not after the clock was set back', () => {
    expect(order({ now: NOW - 2000 })).toMatchObject({ start: { ms: 90_000 } });
    expect(order({ now: NOW - 3_600_000 })).toEqual({ stopAllBut: `s1 ${NOW} 90` });
  });
});

describe('the rest that is saved', () => {
  let test: TestStore;
  let workoutId: string;
  const read = () => readRest(test.store);
  const text = async () => nextText(test.store, (await read())!, test.clock.now, ZONE);
  const set = (exerciseId: string, amount: object, position: number, id = workoutId, logged = NOW) => test.store.put('sets', {
    workout_id: id, exercise_id: exerciseId, position, weight: 0, unit: 'lb', logged_at: logged, ...amount });

  beforeEach(async () => {
    test = await openTestStore(NOW);
    workoutId = await startWorkout(test.store, NOW, ZONE);
  });

  it('says where the set was logged', async () => {
    const setId = await addSet(test.store, workoutId, NOW);
    expect(await read()).toEqual({ setId, at: NOW, seconds: 90, workoutId, exerciseId: 'bench', machineId: null });
  });

  it('ends with the set and with the workout', async () => {
    const setId = await addSet(test.store, workoutId, NOW);
    await deleteSet(test.store, { workoutId, setId }, NOW);
    expect(await read()).toBeNull();
    await undoDelete(test.store, { workoutId, setId }, NOW);
    expect((await read())?.setId).toBe(setId);
    await endWorkout(test.store, workoutId, NOW);
    expect(await read()).toBeNull();
  });

  it('names the weight and reps to do next', async () => {
    await addSet(test.store, workoutId, NOW);
    expect(await text()).toBe('Next: 100 lb × 8');
  });

  it('names reps for body weight and seconds for a hold', async () => {
    await test.store.put('exercises', { id: 'dip', name: 'Dip', kind: 'bodyweight', everywhere: 1 });
    await test.store.put('exercises', { id: 'plank', name: 'Plank', kind: 'bodyweight', measure: 'time', everywhere: 1 });
    await set('dip', { reps: 10 }, 0);
    expect(await text()).toBe('Next: 10 reps');
    await set('plank', { seconds: 45 }, 1);
    expect(await text()).toBe('Next: 45 s');
  });

  it.each([
    ['help', -50, 'Next: Help 50 lb × 8'], ['body weight', 0, 'Next: Body weight × 8'], ['added weight', 25, 'Next: +25 lb × 8'],
  ])('names %s as the exercise does', async (_, weight, expected) => {
    await test.store.put('exercises', { id: 'Pullups', name: 'Pull-up', kind: 'bodyweight', everywhere: 1, primary_muscles: '["lats"]' });
    await set('Pullups', { weight, reps: 8 }, 0);
    expect(await text()).toBe(expected);
  });

  it('names help in the unit that is used', async () => {
    await test.store.put('exercises', { id: 'Pullups', name: 'Pull-up', kind: 'bodyweight', everywhere: 1, primary_muscles: '["lats"]' });
    await settings(test.store).set('unit', 'kg');
    await set('Pullups', { weight: -20, reps: 8, unit: 'kg' }, 0);
    expect(await text()).toBe('Next: Help 20 kg × 8');
  });

  it('leaves the line out without a suggestion', async () => {
    await addSet(test.store, workoutId, NOW);
    const now = (await read())!;
    await endWorkout(test.store, workoutId, NOW);
    expect(await nextText(test.store, now, NOW, ZONE)).toBe('');
  });
});
