import { beforeEach, describe, expect, it } from 'vitest';
import type { Focus } from '../core/groups';
import { createStore } from '../data/store';
import type { LogSet } from '../data/store';
import { saveExerciseSettings } from './exerciseSettings';
import { addGym, chooseGym } from './gyms';
import { startWorkout } from './home';
import { stillOpen } from './openWorkout';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { dayText, endWorkout, readWorkout, setFocus } from './workout';
import type { Workout } from './workout';

const NOW = at('2026-03-05 18:00');
const MINUTE = 60_000;

let test: TestStore;
let gymA: string;
let id: string;

const read = async (now = test.clock.now): Promise<Workout> => (await readWorkout(test.store, id, now, ZONE))!;
const nextIds = async (): Promise<string[]> => (await read()).next.map(({ exerciseId }) => exerciseId);

function log(exerciseId: string, more: Partial<LogSet> = {}): Promise<string> {
  test.clock.now += MINUTE;
  return test.store.logSet({
    workoutId: id, exerciseId, machineId: null, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null, ...more,
  });
}

/** Logs in a workout that is over, then goes on with the one in progress. */
async function earlier(date: string, work: () => Promise<unknown>, gymId = gymA): Promise<void> {
  const current = { id, now: test.clock.now };
  test.clock.now = at(`${date} 18:00`);
  id = await test.store.put('workouts', { gym_id: gymId, date, started_at: test.clock.now, ended_at: test.clock.now });
  await work();
  id = current.id;
  test.clock.now = current.now;
}

const machine = async (machineId: string, exerciseId: string, name: string, gymId = gymA): Promise<void> => {
  await test.store.put('machines', { id: machineId, exercise_id: exerciseId, name });
  await test.store.put('machine_gyms', { machine_id: machineId, gym_id: gymId });
  await test.store.put('exercise_gyms', { exercise_id: exerciseId, gym_id: gymId, available: 1 });
};

beforeEach(async () => {
  test = await openTestStore(NOW);
  const exercise = (key: string, kind: string, primary: string[], secondary: string[] = [], more = {}) =>
    test.store.put('exercises', {
      id: key, name: key, kind, everywhere: kind === 'machine' ? 0 : 1, common: 1,
      primary_muscles: JSON.stringify(primary), secondary_muscles: JSON.stringify(secondary), ...more,
    });
  await exercise('bench', 'barbell', ['chest'], ['triceps']);
  await exercise('raise', 'dumbbell', ['shoulders']);
  await exercise('dip', 'bodyweight', ['triceps']);
  await exercise('fly', 'dumbbell', ['chest'], [], { common: 2 });
  await exercise('squat', 'barbell', ['quadriceps']);
  await exercise('pullUp', 'bodyweight', ['lats']);
  await exercise('plank', 'bodyweight', ['abdominals'], [], { measure: 'time' });
  await exercise('press', 'machine', ['chest'], [], { common: 3 });
  gymA = await addGym(test.store, 'Gym A', NOW);
  id = await startWorkout(test.store, NOW, ZONE);
});

describe('what to do next', () => {
  it('a push day offers push exercises and is labelled', async () => {
    await setFocus(test.store, id, 'push', NOW);
    const workout = await read();
    expect(workout.focus).toBe('push');
    expect(dayText(workout)).toBe('Push day at Gym A');
    expect(workout.next.map(({ exerciseId }) => exerciseId).sort()).toEqual(['bench', 'dip', 'raise']);
    await setFocus(test.store, id, null, NOW);
    expect(dayText(await read())).toBe('Workout at Gym A');
  });

  it('an exercise hidden here is replaced', async () => {
    await setFocus(test.store, id, 'push', NOW);
    const hidden = await test.store.hideAt('bench', null, gymA);
    expect(await nextIds()).toContain('fly');
    expect(await nextIds()).not.toContain('bench');
    await test.store.undoHide(hidden);
    expect(await nextIds()).toContain('bench');
  });

  it('says when the exercise was last done, not its muscle', async () => {
    await earlier('2026-02-27', () => log('fly'));
    await earlier('2026-03-03', () => log('bench'));
    await setFocus(test.store, id, 'push', NOW);
    await log('bench');
    const { next } = await read();
    expect(next.find(({ exerciseId }) => exerciseId === 'fly')).toMatchObject({ daysAgo: 6, muscles: 'Chest' });
    expect(next.find(({ exerciseId }) => exerciseId === 'raise')).toMatchObject({ daysAgo: null });
  });

  it('never repeats an exercise of this workout, also after midnight', async () => {
    test.clock.now = at('2026-03-05 23:50');
    await log('bench');
    test.clock.now = at('2026-03-06 00:10');
    await setFocus(test.store, id, 'push', test.clock.now);
    expect(await nextIds()).not.toContain('bench');
  });

  it('offers the machine used last here, with its own name', async () => {
    await machine('old', 'press', 'Red Press');
    await machine('new', 'press', 'Blue Press');
    await earlier('2026-02-20', () => log('press', { machineId: 'old' }));
    await earlier('2026-02-27', () => log('press', { machineId: 'new' }));
    await test.store.hideAt('bench', null, gymA);
    await test.store.hideAt('fly', null, gymA);
    await setFocus(test.store, id, 'push', NOW);
    const press = async () => (await read()).next.find(({ exerciseId }) => exerciseId === 'press');
    expect(await press()).toMatchObject({ machineId: 'new', title: 'Blue Press', type: 'Press' });
    await test.store.hideAt('press', 'new', gymA);
    expect(await press()).toMatchObject({ machineId: 'old', title: 'Red Press' });
  });

  it('an exercise that is no longer on a machine does not show one', async () => {
    await machine('iso', 'press', 'Iso Press');
    await saveExerciseSettings(test.store, { exerciseId: 'press', machineId: 'iso', gymId: gymA }, { kind: 'barbell' });
    for (const other of ['bench', 'fly']) await test.store.remove('exercises', other);
    expect((await read()).next.find(({ exerciseId }) => exerciseId === 'press')).toMatchObject({ machineId: null, title: 'press', type: null });
  });

  it('two machines with one name show their gyms', async () => {
    const gymB = await addGym(test.store, 'Gym B', NOW);
    await chooseGym(test.store, gymA, NOW);
    await machine('a', 'press', 'Iso Press');
    await machine('b', 'press', 'Iso Press', gymB);
    for (const other of ['bench', 'fly']) await test.store.hideAt(other, null, gymA);
    await setFocus(test.store, id, 'push', NOW);
    expect((await read()).next.find(({ exerciseId }) => exerciseId === 'press'))
      .toMatchObject({ machineId: 'a', title: 'Iso Press', type: 'Press, at Gym A' });
    await log('press', { machineId: 'a' });
    expect((await read()).done[0]).toMatchObject({ title: 'Iso Press', type: 'Press, at Gym A' });
  });

  it('without a gym offers what is everywhere', async () => {
    await machine('a', 'press', 'Iso Press');
    await test.store.put('workouts', { id, gym_id: null });
    await setFocus(test.store, id, 'push', NOW);
    const workout = await read();
    expect(workout).toMatchObject({ gymId: null, gymName: null });
    expect(dayText(workout)).toBe('Push day');
    expect(workout.next.map(({ exerciseId }) => exerciseId).sort()).toEqual(['bench', 'dip', 'raise']);
  });
});

describe('days rested', () => {
  it('counts the whole history and this workout', async () => {
    await earlier('2024-03-05', () => log('squat'));
    await log('bench');
    const { rest } = await read();
    expect(Object.fromEntries(rest.map(({ group, days }) => [group, days])))
      .toEqual({ Legs: 730, Chest: 0, Shoulders: null, Arms: null, Back: null });
  });
});

describe('done today', () => {
  it('has a card for each exercise and machine in the order started, with every set', async () => {
    await machine('a', 'press', 'Red Press');
    await machine('b', 'press', 'Blue Press');
    await log('press', { machineId: 'a', weight: 50 });
    await log('bench', { weight: 95, reps: 12 });
    await log('press', { machineId: 'b' });
    await log('press', { machineId: 'a', weight: 60 });
    await log('plank', { weight: 0, reps: null, seconds: 45 });
    const { done } = await read();
    expect(done.map(({ title, muscles, sets }) => [title, muscles, sets.map(({ weight }) => weight)])).toEqual([
      ['Red Press', 'Chest', [50, 60]], ['bench', 'Chest, also triceps', [95]], ['Blue Press', 'Chest', [100]],
      ['plank', 'Abdominals', [0]],
    ]);
    expect(done[3].sets[0]).toMatchObject({ reps: null, seconds: 45 });
  });

  it('a record is marked, also after a set is deleted', async () => {
    await earlier('2026-03-01', () => log('bench', { weight: 100, reps: 8 }));
    await log('bench', { weight: 90, reps: 8 });
    const heavy = await log('bench', { weight: 120, reps: 8 });
    await log('bench', { weight: 110, reps: 8 });
    const marks = async () => (await read()).done[0].sets.map(({ record }) => record);
    expect(await marks()).toEqual([false, true, false]);
    await test.store.remove('sets', heavy);
    expect(await marks()).toEqual([false, true]);
  });

  it('marks nothing the first time an exercise is done, and compares a machine only with itself', async () => {
    await machine('a', 'press', 'Red Press');
    await machine('b', 'press', 'Blue Press');
    await earlier('2026-03-01', () => log('press', { machineId: 'a', weight: 50 }));
    for (const weight of [100, 120]) await log('press', { machineId: 'b', weight });
    await log('press', { machineId: 'a', weight: 60 });
    expect((await read()).done.map(({ sets }) => sets.map(({ record }) => record))).toEqual([[false, false], [true]]);
  });

  it('compares in one unit, and holds by their length', async () => {
    await earlier('2026-03-01', async () => {
      await log('bench', { weight: 100 });
      await log('plank', { weight: 0, reps: null, seconds: 40 });
    });
    await log('bench', { weight: 45, unit: 'kg' });
    await log('bench', { weight: 46, unit: 'kg' });
    await log('plank', { weight: 0, reps: null, seconds: 40 });
    await log('plank', { weight: 0, reps: null, seconds: 41 });
    expect((await read()).done.map(({ sets }) => sets.map(({ record }) => record))).toEqual([[false, true], [false, true]]);
  });

  it('a body-weight exercise has a record for more reps, and for more added weight', async () => {
    await earlier('2026-03-01', () => log('dip', { weight: 0, reps: 10 }));
    for (const [weight, reps] of [[0, 10], [0, 11], [10, 5], [10, 5]]) await log('dip', { weight, reps });
    expect((await read()).done[0].sets.map(({ record }) => record)).toEqual([false, true, true, false]);
  });

  it('earlier sets of 0 reps or 0 seconds do not make a first day', async () => {
    await earlier('2026-03-01', async () => {
      await log('bench', { reps: 0 });
      await log('plank', { weight: 0, reps: null, seconds: 0 });
    });
    for (const weight of [100, 120]) await log('bench', { weight });
    for (const seconds of [30, 40]) await log('plank', { weight: 0, reps: null, seconds });
    expect((await read()).done.map(({ sets }) => sets.map(({ record }) => record))).toEqual([[false, false], [false, false]]);
  });

  it('shows a machine exercise whose sets have no machine, without records', async () => {
    await earlier('2026-03-01', () => log('raise', { weight: 20 }));
    await log('raise', { weight: 30 });
    await log('bench');
    await test.store.put('exercises', { id: 'hang', name: 'hang', kind: 'other', measure: 'time', primary_muscles: '["forearms"]' });
    await earlier('2026-03-01', () => log('hang', { weight: 0, reps: null, seconds: 30 }));
    await log('hang', { weight: 0, reps: null, seconds: 40 });
    for (const exercise of ['raise', 'hang']) await test.store.put('exercises', { id: exercise, kind: 'machine' });
    const { done } = await read();
    expect(done.map(({ exerciseId }) => exerciseId)).toEqual(['raise', 'bench', 'hang']);
    expect(done[0].sets).toMatchObject([{ weight: 30, record: false }]);
    expect(done[2].sets).toMatchObject([{ seconds: 40, record: false }]);
    await endWorkout(test.store, id, test.clock.now + MINUTE);
    expect(await readWorkout(test.store, id, test.clock.now, ZONE)).toBeNull();
  });

  it('does not hide another error', async () => {
    await log('bench');
    const broken = { ...test.store, history: async () => { throw new Error('disk full'); } };
    await expect(readWorkout(broken, id, test.clock.now, ZONE)).rejects.toThrow('disk full');
  });

  it('is empty at first', async () => {
    expect((await read()).done).toEqual([]);
  });
});

describe('a workout in progress', () => {
  it('counts whole minutes since the start', async () => {
    expect((await read(NOW + 42 * MINUTE + 59_000)).minutes).toBe(42);
    expect((await read(NOW - MINUTE)).minutes).toBe(0);
  });

  it('reading after a restart gives the same workout', async () => {
    await earlier('2026-03-01', () => log('bench', { weight: 90 }));
    await setFocus(test.store, id, 'push', NOW);
    await log('bench');
    await log('dip', { weight: 0 });
    const before = await read();
    const restarted = createStore(test.db, { now: () => test.clock.now, newId: () => 'other' });
    expect((await restarted.openWorkout())?.id).toBe(id);
    expect(await readWorkout(restarted, id, test.clock.now, ZONE)).toEqual(before);
  });

  it('is null once it has ended, was removed or never was', async () => {
    await test.store.put('workouts', { id, ended_at: NOW });
    expect(await readWorkout(test.store, id, NOW, ZONE)).toBeNull();
    await test.store.remove('workouts', id);
    expect(await readWorkout(test.store, id, NOW, ZONE)).toBeNull();
    expect(await readWorkout(test.store, 'none', NOW, ZONE)).toBeNull();
  });
});

describe('ending', () => {
  const saved = () => test.store.get<{ ended_at: number | null; focus: Focus | null }>('workouts', id);

  it('ends one with a set now, and removes an empty one', async () => {
    await log('bench');
    await endWorkout(test.store, id, NOW + 50 * MINUTE);
    expect(await saved()).toMatchObject({ ended_at: NOW + 50 * MINUTE });
    id = await startWorkout(test.store, NOW + 60 * MINUTE, ZONE);
    await endWorkout(test.store, id, NOW + 61 * MINUTE);
    expect(await saved()).toBeNull();
  });

  it('keeps the time of one that has already ended', async () => {
    await log('bench');
    await endWorkout(test.store, id, NOW + 5 * MINUTE);
    await endWorkout(test.store, id, NOW + 6 * MINUTE);
    expect(await saved()).toMatchObject({ ended_at: NOW + 5 * MINUTE });
  });

  it('after 2 hours without a set it is no longer open, and its focus stays', async () => {
    await log('bench');
    const lastSet = test.clock.now;
    expect(await stillOpen(test.store, id, lastSet + 119 * MINUTE)).toMatchObject({ id, gym_id: gymA, last_set_at: lastSet });
    await setFocus(test.store, id, 'push', lastSet + 120 * MINUTE);
    expect(await saved()).toMatchObject({ ended_at: lastSet, focus: null });
    expect(await stillOpen(test.store, id, lastSet)).toBeNull();
    await endWorkout(test.store, id, lastSet + 130 * MINUTE);
    expect(await test.store.wasLeftOpen(id)).toBe(true);
    expect(await saved()).toMatchObject({ ended_at: lastSet });
  });
});
