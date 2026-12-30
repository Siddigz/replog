import { beforeEach, describe, expect, it } from 'vitest';
import { addGym, chooseGym } from './gyms';
import { openText, readHome, sinceText, startWorkout } from './home';
import type { Home } from './home';
import { closeStaleWorkouts } from './openWorkout';
import { settings } from './settings';
import { addSet, at, openTestStore, pastWorkout, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { endWorkout } from './workout';

// 2026-03-05 is a Thursday.
const NOW = at('2026-03-05 18:00');

let test: TestStore;
const home = (now = NOW): Promise<Home> => readHome(test.store, now, ZONE);
const train = async (...dates: string[]): Promise<void> => {
  for (const date of dates) await pastWorkout(test, date);
};

beforeEach(async () => {
  test = await openTestStore(NOW);
});

describe('days since the last workout', () => {
  it('no history gives null days', async () => {
    expect((await home()).daysSince).toBeNull();
  });

  it('counts calendar days, also just after midnight', async () => {
    await train('2026-03-01', '2026-03-04');
    expect((await home()).daysSince).toBe(1);
    expect((await home(at('2026-03-05 00:01'))).daysSince).toBe(1);
    expect((await home(at('2026-03-04 23:59'))).daysSince).toBe(0);
  });

  it('a workout without sets does not count as trained', async () => {
    await startWorkout(test.store, NOW, ZONE);
    const { daysSince, week, weeks } = await home();
    expect(daysSince).toBeNull();
    expect(week.days).toEqual([]);
    expect(weeks.flat().some((day) => day.trained)).toBe(false);
  });

  it('counts a workout dated tomorrow, after travelling west, as today', async () => {
    await train('2026-03-06');
    const { daysSince, week } = await home();
    expect(daysSince).toBe(0);
    expect(week.days).toEqual(['Thu']);
  });

  it.each([
    [null, 'No workouts yet'], [0, 'days since your last workout'], [1, 'day since your last workout'],
    [3, 'days since your last workout'],
  ])('%s days reads "%s"', (days, text) => {
    expect(sinceText(days)).toBe(text);
  });
});

describe('the week and the map', () => {
  it('the week starts on Monday and the map on Sunday', async () => {
    await train('2026-03-01', '2026-03-02');
    const { week, weeks } = await home();
    expect(week).toEqual({ days: ['Mon'], goal: 3 });
    expect(weeks).toHaveLength(12);
    expect(weeks.every((days) => days.length === 7)).toBe(true);
    expect(weeks[0][0].date).toBe('2025-12-14');
    expect(weeks[11].map(({ date }) => date)).toEqual(['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04',
      '2026-03-05', '2026-03-06', '2026-03-07']);
    expect(weeks[11].map(({ trained }) => trained)).toEqual([true, true, false, false, false, false, false]);
    expect(weeks[11].map(({ today }) => today)).toEqual([false, false, false, false, true, false, false]);
    expect(weeks[11].map(({ future }) => future)).toEqual([false, false, false, false, false, true, true]);
  });

  it('on a Sunday the map starts a new week and the goal does not', async () => {
    await train('2026-03-02', '2026-03-08');
    const { week, weeks } = await home(at('2026-03-08 12:00'));
    expect(week.days).toEqual(['Mon', 'Sun']);
    expect(weeks[11][0]).toEqual({ date: '2026-03-08', trained: true, future: false, today: true });
  });

  it('shows every day trained, also beyond the goal, and a day once', async () => {
    await settings(test.store).set('weeklyGoal', 2);
    await train('2026-03-02', '2026-03-03', '2026-03-03', '2026-03-05');
    expect((await home()).week).toEqual({ days: ['Mon', 'Tue', 'Thu'], goal: 2 });
  });
});

describe('the time of a workout in progress', () => {
  it('is only there while there is one', async () => {
    expect((await home()).openSince).toBeNull();
    const id = await startWorkout(test.store, NOW, ZONE);
    expect((await home()).openSince).toBe(NOW);
    await addSet(test.store, id, NOW);
    await endWorkout(test.store, id, NOW + 1);
    expect((await home()).openSince).toBeNull();
  });

  it('counts from the arrival, as the workout screen does', async () => {
    const gymId = await addGym(test.store, 'Gym A', NOW);
    await test.store.put('visits', { gym_id: gymId, arrived_at: NOW - 10 * 60_000 });
    await startWorkout(test.store, NOW, ZONE);
    const { openSince } = await home();
    expect(openText(openSince!, gymId, NOW + 32 * 60_000)).toBe('At the gym: 42 min');
  });

  it('says where', () => {
    expect(openText(NOW, 'home', NOW)).toBe('At home: 0 min');
    expect(openText(NOW, null, NOW + 60_000)).toBe('Workout: 1 min');
  });
});

describe('starting a workout', () => {
  it('starting twice gives one workout', async () => {
    const start = (now: number) => startWorkout(test.store, now, ZONE);
    const [first, second] = await Promise.all([start(NOW), start(NOW + 1)]);
    expect(second).toBe(first);
    expect(await start(NOW + 1000)).toBe(first);
    expect(await test.store.list('workouts')).toHaveLength(1);
  });

  it('keeps the gym and the local date', async () => {
    const gymId = await addGym(test.store, 'Gym A', NOW);
    const id = await startWorkout(test.store, at('2026-03-05 23:30'), ZONE);
    expect(await test.store.get('workouts', id)).toMatchObject({ gym_id: gymId, date: '2026-03-05', ended_at: null });
    expect((await home()).open).toMatchObject({ id, gym_id: gymId });
  });

  it('uses a gym that was tapped just before', async () => {
    const first = await addGym(test.store, 'Gym A', NOW);
    await addGym(test.store, 'Gym B', NOW);
    const [, id] = await Promise.all([chooseGym(test.store, first, NOW), startWorkout(test.store, NOW, ZONE)]);
    expect(await test.store.get('workouts', id)).toMatchObject({ gym_id: first });
  });

  it('ends a workout that was left open instead of going on with it', async () => {
    const old = await startWorkout(test.store, at('2026-03-05 10:00'), ZONE);
    await addSet(test.store, old, at('2026-03-05 10:30'));
    const id = await startWorkout(test.store, NOW, ZONE);
    expect(id).not.toBe(old);
    expect(await test.store.get('workouts', old)).toMatchObject({ ended_at: at('2026-03-05 10:30') });
  });
});

describe('a workout that was never ended', () => {
  const close = (now: number) => closeStaleWorkouts(test.store, now);

  it('a workout left open yesterday ends at its last set', async () => {
    const id = await startWorkout(test.store, at('2026-03-04 18:00'), ZONE);
    const lastSet = at('2026-03-04 18:40');
    await addSet(test.store, id, lastSet);
    await close(NOW);
    expect(await test.store.get('workouts', id)).toMatchObject({ ended_at: lastSet });
    expect((await home()).open).toBeNull();
  });

  it('is removed when it is empty', async () => {
    const id = await startWorkout(test.store, at('2026-03-04 18:00'), ZONE);
    await close(NOW);
    expect(await test.store.get('workouts', id)).toBeNull();
  });

  it('stays open within 2 hours', async () => {
    const id = await startWorkout(test.store, NOW, ZONE);
    await close(NOW + 119 * 60_000);
    expect((await home()).open?.id).toBe(id);
  });

  it('is closed even when a newer one is still open', async () => {
    for (const [id, time] of [['old', '2026-03-03 18:00'], ['older', '2026-03-02 18:00'], ['new', '2026-03-05 17:50']]) {
      await test.store.put('workouts', { id, date: time.slice(0, 10), started_at: at(time) });
    }
    await close(NOW);
    expect((await test.store.list<{ id: string }>('workouts')).map(({ id }) => id)).toEqual(['new']);
  });
});
