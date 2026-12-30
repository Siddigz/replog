import { beforeEach, describe, expect, it } from 'vitest';
import { HOME } from '../core/home';
import type { SqlValue } from '../data/db';
import { startWorkout } from './home';
import { settings } from './settings';
import { readStats, smoothed } from './stats';
import type { Stats } from './stats';
import { openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A moment in ZONE, in winter or summer. */
const local = (time: string): number => {
  const winter = Date.parse(`${time.replace(' ', 'T')}:00-05:00`);
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', hourCycle: 'h23' }).format(winter));
  return hour === Number(time.slice(11, 13)) ? winter : winter - 60 * MINUTE;
};
// 2026-03-19 is a Thursday, 11 days after the clocks changed.
const NOW = local('2026-03-19 20:00');

let test: TestStore;
let count = 0;
interface SetGiven { exercise?: string; machine?: string; weight?: number; unit?: 'lb' | 'kg'; reps?: number; seconds?: number }

async function past(when: string, sets: SetGiven[] = [{}], { minutes = 60, id = `w${count++}`, ...more }: { minutes?: number; id?: string } & Record<string, SqlValue> = {}) {
  const start = local(when);
  await test.store.put('workouts', {
    id, gym_id: 'gymA', date: when.slice(0, 10), started_at: start, ended_at: start + minutes * MINUTE, ...more,
  });
  for (const [position, { exercise = 'bench', machine = null, weight = 100, unit = 'lb', reps = 8, seconds = null }] of sets.entries()) {
    await test.store.put('sets', {
      workout_id: id, exercise_id: exercise, machine_id: machine, position, weight, unit,
      reps: seconds === null ? reps : null, seconds, logged_at: start,
    });
  }
}
const imported = (date: string, sets?: SetGiven[]) => past(`${date} 12:00`, sets, { id: `fn-w-${date}`, gym_id: null, minutes: 0 });
const read = (exercise: { exerciseId: string; machineId: string | null } | null = null, now = NOW): Promise<Stats> =>
  readStats(test.store, { exercise }, now, ZONE);
const progress = async (...of: Parameters<typeof read>) => (await read(...of)).progress!;

beforeEach(async () => {
  test = await openTestStore(NOW);
  await test.store.put('gyms', { id: 'gymA', name: 'Gym A' });
  await test.store.put('gyms', { id: 'gymB', name: 'Gym B' });
  await test.store.put('exercises', { id: 'squat', name: 'Squat', kind: 'barbell', everywhere: 1 });
  await test.store.put('exercises', { id: 'press', name: 'Press', kind: 'machine' });
  await test.store.put('exercises', { id: 'dip', name: 'Dip', kind: 'bodyweight' });
  await test.store.put('exercises', { id: 'hang', name: 'Hang', kind: 'bodyweight', measure: 'time' });
});

it('without any workout has nothing, and no made-up numbers', async () => {
  expect(await read()).toMatchObject({
    workoutsThisYear: 0, usualMinutes: null, progress: null, exercises: [], hasWorkouts: false, times: [], goal: 3,
    bodyWeight: { points: [], dots: [], unit: 'lb' }, gyms: [],
  });
});

describe('the two numbers', () => {
  it('counts the workouts of this year, also two in a day, imported ones and the one going on', async () => {
    await past('2025-12-31 18:00');
    await past('2026-01-01 09:00');
    await past('2026-01-01 18:00');
    await imported('2026-01-05');
    await past('2026-01-06 18:00', []);
    const workoutId = await startWorkout(test.store, NOW, ZONE);
    await test.store.logSet({ workoutId, exerciseId: 'bench', machineId: null, weight: 1, unit: 'lb', reps: 1, seconds: null, suggestedReps: null });
    expect((await read()).workoutsThisYear).toBe(4);
  });

  it('the usual workout is the middle one of the last year, without imported ones', async () => {
    await past('2024-12-01 18:00', [{}], { minutes: 500 });
    await past('2026-01-01 18:00', [{}], { minutes: 40 });
    await past('2026-01-02 18:00', [{}], { minutes: 55 });
    await past('2026-01-03 18:00', [{}], { minutes: 300 });
    for (const date of ['2026-02-01', '2026-02-02', '2026-02-03']) await imported(date);
    expect((await read()).usualMinutes).toBe(55);
    await past('2026-01-04 18:00', [{}], { minutes: 60 });
    expect((await read()).usualMinutes).toBe(58);
  });

  it('a workout through the clock change is as long as it took', async () => {
    // From 1:30 to 3:30 on the clock.
    await past('2026-03-08 01:30', [{}], { minutes: 60 });
    expect((await read()).usualMinutes).toBe(60);
  });
});

describe('progress', () => {
  it('starts with the exercise done in the most workouts of the last 8 weeks', async () => {
    for (const date of ['2025-06-01', '2025-06-02', '2025-06-03', '2025-06-04']) await past(`${date} 18:00`, [{}]);
    // More sets, but in fewer workouts.
    await past('2026-03-01 18:00', [{ exercise: 'dip' }, { exercise: 'dip' }, { exercise: 'dip' }, { exercise: 'dip' }, { exercise: 'squat' }]);
    await past('2026-03-03 18:00', [{ exercise: 'squat' }]);
    expect(await progress()).toMatchObject({ exerciseId: 'squat', title: 'Squat' });
  });

  it('or with the one done last, when nothing was done since', async () => {
    await past('2025-06-01 18:00', [{ exercise: 'squat' }]);
    await past('2025-06-02 18:00', [{}]);
    expect(await progress()).toMatchObject({ exerciseId: 'bench' });
  });

  it('has the heaviest set of each of the last 12 sessions, with the day and the weight', async () => {
    for (let day = 1; day <= 14; day++) {
      await past(`2026-02-${String(day).padStart(2, '0')} 18:00`, [{ weight: 50, reps: 12 }, { weight: 100 + day }, { weight: 60 }]);
    }
    const { points, unit, from, to } = await progress();
    expect(points.map(({ value }) => value)).toEqual([103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114]);
    expect(points[0]).toEqual({ date: '2026-02-03', value: 103, detail: '103 lb, Feb 3' });
    expect([unit, from, to]).toEqual(['lb', 'Feb 3', 'Feb 14']);
  });

  it('has imported workouts, one point for two workouts in a day, and says Today', async () => {
    await imported('2025-11-06', [{ weight: 80 }]);
    await past('2026-03-19 08:00', [{ weight: 90 }]);
    await past('2026-03-19 18:00', [{ weight: 85 }]);
    const { points, from, to } = await progress();
    expect(points.map(({ value, detail }) => [value, detail])).toEqual([[80, '80 lb, Nov 6, 2025'], [90, '90 lb, today']]);
    expect([from, to]).toEqual(['Nov 6, 2025', 'Today']);
  });

  it('leaves out sets of 0 reps', async () => {
    await past('2026-03-01 18:00', [{ weight: 300, reps: 0 }, { weight: 90 }]);
    await past('2026-03-02 18:00', [{ weight: 300, reps: 0 }]);
    expect((await progress()).points.map(({ value }) => value)).toEqual([90]);
  });

  it('is in the unit of the machine, and each machine has its own', async () => {
    await test.store.put('machines', { id: 'm', exercise_id: 'press', name: 'Red Press', unit: 'kg' });
    await test.store.put('machines', { id: 'n', exercise_id: 'press', name: 'Blue Press' });
    await past('2026-03-01 18:00', [{ exercise: 'press', machine: 'm', weight: 100, unit: 'lb' }]);
    await past('2026-03-02 18:00', [{ exercise: 'press', machine: 'm', weight: 50, unit: 'kg' }, { exercise: 'press', machine: 'n', weight: 70 }]);
    const { exercises } = await read();
    expect(exercises.map(({ title, detail }) => [title, detail])).toEqual([
      ['Blue Press', 'Press, 17 days ago'], ['Red Press', 'Press, 17 days ago'],
    ]);
    expect(await progress({ exerciseId: 'press', machineId: 'm' })).toMatchObject({
      title: 'Red Press', unit: 'kg', points: [{ value: 45.4 }, { value: 50 }],
    });
    expect((await progress({ exerciseId: 'press', machineId: 'n' })).points).toHaveLength(1);
  });

  it('counts reps without a weight, and seconds for a hold', async () => {
    await past('2026-03-01 18:00', [{ exercise: 'dip', weight: 0, reps: 9 }, { exercise: 'dip', weight: 0, reps: 12 }, { exercise: 'hang', weight: 0, seconds: 40 }]);
    await past('2026-03-02 18:00', [{ exercise: 'dip', weight: 0, reps: 1 }, { exercise: 'hang', weight: 0, seconds: 35 }]);
    expect(await progress({ exerciseId: 'dip', machineId: null })).toMatchObject({
      unit: 'reps', points: [{ value: 12, detail: '12 reps, Mar 1' }, { value: 1, detail: '1 rep, Mar 2' }],
    });
    expect(await progress({ exerciseId: 'hang', machineId: null })).toMatchObject({ unit: 's', points: [{ value: 40 }, { value: 35, detail: '35 s, Mar 2' }] });
  });

  it('follows the last session when weight was added to some', async () => {
    const dip = { exerciseId: 'dip', machineId: null };
    await past('2026-03-01 18:00', [{ exercise: 'dip', weight: 0, reps: 12 }]);
    await past('2026-03-02 18:00', [{ exercise: 'dip', weight: 10, reps: 8 }]);
    expect(await progress(dip)).toMatchObject({ unit: 'lb', points: [{ value: 0 }, { value: 10 }] });
    await past('2026-03-03 18:00', [{ exercise: 'dip', weight: 0, reps: 13 }]);
    expect(await progress(dip)).toMatchObject({ unit: 'reps', points: [{ value: 12 }, { value: 8 }, { value: 13 }] });
  });

  it('says no added weight, with the most reps, and never 0 lb', async () => {
    const dip = { exerciseId: 'dip', machineId: null };
    await past('2026-03-01 09:00', [{ exercise: 'dip', weight: 0, reps: 9 }]);
    await past('2026-03-01 18:00', [{ exercise: 'dip', weight: 0, reps: 12 }, { exercise: 'dip', weight: 0, reps: 10 }]);
    await past('2026-03-02 18:00', [{ exercise: 'dip', weight: 0, reps: 1 }]);
    await past('2026-03-03 18:00', [{ exercise: 'dip', weight: 0, reps: 12 }, { exercise: 'dip', weight: 10, reps: 5 }]);
    const { points, first } = await progress(dip);
    expect(points.map(({ value, detail }) => [value, detail])).toEqual([
      [0, '12 reps, no added weight, Mar 1'], [0, '1 rep, no added weight, Mar 2'], [10, '10 lb, Mar 3'],
    ]);
    expect(first).toBe('no weight');
  });

  describe('of a pull-up, with help or added weight', () => {
    const pullUp = { exerciseId: 'Pullups', machineId: null };
    const pull = (weight: number, reps = 8) => ({ exercise: 'Pullups', weight, reps });
    beforeEach(() => test.store.put('exercises', { id: 'Pullups', name: 'Pull-Up', kind: 'bodyweight' }));

    it('goes up from help over body weight to added weight, in words', async () => {
      await past('2026-03-02 18:00', [pull(-50), pull(-20, 5)]);
      await past('2026-03-05 18:00', [pull(0, 5), pull(-30)]);
      await past('2026-03-09 18:00', [pull(10, 3)]);
      const { points, unit, first, now } = await progress(pullUp);
      expect(points.map(({ value }) => value)).toEqual([-20, 0, 10]);
      expect(points.map(({ detail }) => detail)).toEqual(['Help 20 lb, Mar 2', 'Body weight, Mar 5', '+10 lb, Mar 9']);
      expect({ unit, first, now }).toEqual({ unit: 'lb', first: 'Help 20 lb', now: '+10 lb' });
    });

    it('stays about weight with help only, and when the last time was body weight', async () => {
      await past('2026-03-02 18:00', [pull(-50)]);
      await past('2026-03-05 18:00', [pull(-45)]);
      expect(await progress(pullUp)).toMatchObject({ unit: 'lb', points: [{ value: -50 }, { value: -45 }], now: 'Help 45 lb' });
      await past('2026-03-09 18:00', [pull(0)]);
      expect(await progress(pullUp)).toMatchObject({ unit: 'lb', points: [{ value: -50 }, { value: -45 }, { value: 0 }], now: 'Body weight' });
    });

    it('counts reps when the sessions shown are all at body weight', async () => {
      await past('2026-02-02 18:00', [pull(-50)]);
      for (let i = 0; i < 12; i++) await past(`2026-03-${String(i + 1).padStart(2, '0')} 18:00`, [pull(0, i + 1)]);
      expect(await progress(pullUp)).toMatchObject({ unit: 'reps', now: '12 reps' });
    });
  });

  it('leaves out what was deleted, and goes on with another when the chosen one is', async () => {
    await past('2026-03-01 18:00', [{ exercise: 'squat' }, {}]);
    await test.store.remove('exercises', 'squat');
    expect((await read()).exercises.map(({ title }) => title)).toEqual(['Bench']);
    expect(await progress({ exerciseId: 'squat', machineId: null })).toMatchObject({ exerciseId: 'bench' });
  });
});

describe('weeks and days', () => {
  it('has 12 weeks from Monday, in which a day counts once, as for the goal', async () => {
    await settings(test.store).set('weeklyGoal', 4);
    // This week is from 2026-03-16. The first of the 12 is from 2025-12-29, and so goes through New Year.
    await past('2025-12-28 18:00');
    await past('2025-12-31 18:00');
    await past('2026-01-01 09:00');
    await past('2026-01-01 18:00');
    await imported('2026-01-04');
    await past('2026-03-15 18:00');
    await past('2026-03-16 18:00');
    const { weeks, goal } = await read();
    expect(goal).toBe(4);
    expect(weeks.map(({ value }) => value)).toEqual([3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1]);
    expect(weeks[0]).toMatchObject({ detail: '3 days, week of Dec 29', marked: true });
    expect(weeks[11]).toMatchObject({ detail: '1 day, this week', marked: true });
    expect(weeks[10]).toMatchObject({ marked: false });
    expect(weeks.map(({ name }) => name).filter(Boolean)).toEqual(['Jan', 'Feb', 'Mar']);
  });

  it('counts a workout dated tomorrow, after travelling west, as today', async () => {
    await past('2026-03-20 01:00');
    const { weeks, days } = await read();
    expect(weeks[11].value).toBe(1);
    expect(days[3].value).toBe(1);
  });

  it('counts each day of the week in the last year, and marks the most', async () => {
    await past('2025-03-10 18:00');
    await past('2026-03-02 18:00');
    await past('2026-03-09 18:00');
    await past('2026-03-10 18:00');
    await imported('2026-03-11');
    const { days } = await read();
    expect(days.map(({ name, value }) => `${name} ${value}`)).toEqual(['Mon 2', 'Tue 1', 'Wed 1', 'Thu 0', 'Fri 0', 'Sat 0', 'Sun 0']);
    expect(days.map(({ marked }) => marked)).toEqual([true, false, false, false, false, false, false]);
    expect([days[0].detail, days[1].detail, days[3].detail]).toEqual(['2 Mondays', '1 Tuesday', 'No Thursdays']);
  });
});

describe('the usual times', () => {
  const times = async (now = NOW) => (await read(null, now)).times;
  const counts = async () => (await times()).map(({ name, value }) => `${name} ${value}`);

  it('counts the workouts that began in each 3 hours, from 6 am, and marks the most', async () => {
    for (const time of ['06:00', '08:59', '09:00', '12:00', '18:00', '18:30', '20:59', '23:59']) {
      await past(`2026-03-0${1 + count % 9} ${time}`);
    }
    const bars = await times();
    expect(bars.map(({ name, value }) => `${name} ${value}`)).toEqual(['6 am 2', '9 am 1', 'noon 1', '3 pm 0', '6 pm 3', '9 pm 1']);
    expect(bars.map(({ marked }) => marked)).toEqual([false, false, false, false, true, false]);
    expect(bars.map(({ detail }) => detail)).toEqual([
      '2 workouts, 6 to 9 am', '1 workout, 9 am to noon', '1 workout, noon to 3 pm', 'No workouts, 3 to 6 pm', '3 workouts, 6 to 9 pm',
      '1 workout, 9 pm to midnight',
    ]);
  });

  it('starts earlier when there is a workout in the night', async () => {
    for (const time of ['03:10', '18:00', '18:00', '18:00', '18:00']) await past(`2026-03-0${1 + count % 9} ${time}`);
    expect((await times())[0]).toMatchObject({ name: '3 am', value: 1, detail: '1 workout, 3 to 6 am' });
    await past('2026-03-11 00:20');
    expect((await counts()).slice(0, 3)).toEqual(['12 am 1', '3 am 1', '6 am 0']);
    expect((await times())[0].detail).toBe('1 workout, midnight to 3 am');
  });

  it('goes by the clock on the wall before and after a clock change', async () => {
    for (const date of ['2026-03-05', '2026-03-06', '2026-03-07', '2026-03-09', '2026-03-10']) await past(`${date} 18:10`);
    expect((await counts())[4]).toBe('6 pm 5');
  });

  it('goes by the arrival at the gym when there is one', async () => {
    for (const date of ['2026-03-05', '2026-03-06', '2026-03-09', '2026-03-10']) await past(`${date} 18:10`);
    await past('2026-03-11 18:10');
    await test.store.put('visits', { gym_id: 'gymA', arrived_at: local('2026-03-11 17:50') });
    expect((await counts()).slice(3, 5)).toEqual(['3 pm 1', '6 pm 4']);
    // Before midnight, of a workout started after it.
    await past('2026-03-13 00:05');
    await test.store.put('visits', { gym_id: 'gymA', arrived_at: local('2026-03-12 23:50') });
    expect(await counts()).toEqual(['6 am 0', '9 am 0', 'noon 0', '3 pm 1', '6 pm 4', '9 pm 1']);
  });

  it('never counts an imported workout, and waits for 5 real times', async () => {
    for (let day = 1; day <= 9; day++) await imported(`2026-02-0${day}`);
    for (const date of ['2026-03-05', '2026-03-06', '2026-03-09', '2026-03-10']) await past(`${date} 18:10`);
    expect(await times()).toEqual([]);
    await past('2026-03-11 18:10');
    expect(await counts()).toEqual(['6 am 0', '9 am 0', 'noon 0', '3 pm 0', '6 pm 5', '9 pm 0']);
  });

  it('leaves out a workout whose day shows that it was in another time zone, and what is over a year old', async () => {
    for (const date of ['2025-03-01', '2026-03-05', '2026-03-06', '2026-03-09', '2026-03-10', '2026-03-11']) await past(`${date} 18:10`);
    // In Tokyo it was already the 13th.
    await past('2026-03-12 19:00', [{}], { date: '2026-03-13' });
    expect((await counts())[4]).toBe('6 pm 5');
  });
});

describe('body weight', () => {
  const weigh = (date: string, value: number, unit = 'lb') =>
    test.store.put('body_weights', { date, measured_at: local(`${date} 08:00`), value, unit });

  it('the smoothed line gets half as close in 7 days, whatever the days between', () => {
    const on = (day: number, value: number) => ({ date: `2026-01-${String(day).padStart(2, '0')}`, value });
    expect(smoothed([on(1, 100), on(8, 110)]).map(({ value }) => value)).toEqual([100, 105]);
    expect(smoothed([on(1, 100), on(15, 110)])[1].value).toBeCloseTo(107.5);
    expect(smoothed([on(1, 100), on(4, 110), on(8, 110)])[2].value).toBeCloseTo(105);
    expect(smoothed([])).toEqual([]);
  });

  it('has the unit of body weight, and what was weighed as the detail', async () => {
    await settings(test.store).set('bodyUnit', 'kg');
    await weigh('2026-03-12', 220.462262);
    await weigh('2026-03-19', 110, 'kg');
    const { points, dots, unit, from, to } = (await read()).bodyWeight;
    expect(unit).toBe('kg');
    expect(dots).toEqual([{ date: '2026-03-12', value: 100 }, { date: '2026-03-19', value: 110 }]);
    expect(points).toEqual([
      { date: '2026-03-12', value: 100, detail: '100 kg, Mar 12' }, { date: '2026-03-19', value: 105, detail: '110 kg, today' },
    ]);
    expect([from, to]).toEqual(['Mar 12', 'Today']);
  });

  it('ends with what was last weighed, and starts with what was weighed first', async () => {
    await weigh('2026-03-12', 170);
    await weigh('2026-03-19', 174);
    expect((await read()).bodyWeight).toMatchObject({ first: '170', now: '174 lb' });
  });

  it('takes the one before along when only one is in the 12 weeks', async () => {
    await weigh('2025-03-01', 190);
    await weigh('2025-06-01', 180);
    expect((await read()).bodyWeight.points).toHaveLength(2);
    await weigh('2026-03-18', 170);
    const { points, dots } = (await read()).bodyWeight;
    expect(dots.map(({ value }) => value)).toEqual([180, 170]);
    expect(points.map(({ detail }) => detail)).toEqual(['180 lb, Jun 1, 2025', '170 lb, Mar 18']);
  });

  it('shows the 12 weeks up to the last one, smoothed from what came before', async () => {
    await weigh('2025-09-24', 200);
    await weigh('2025-10-01', 180);
    await weigh('2025-10-08', 180);
    await weigh('2025-12-20', 180);
    const { points } = (await read()).bodyWeight;
    expect(points.map(({ date }) => date)).toEqual(['2025-10-01', '2025-10-08', '2025-12-20']);
    expect(points[0].value).toBeGreaterThan(180);
  });

  it('has the last one of a day', async () => {
    await test.store.put('body_weights', { id: 'late', date: '2026-03-19', measured_at: 2, value: 171, unit: 'lb' });
    await test.store.put('body_weights', { id: 'early', date: '2026-03-19', measured_at: 1, value: 170, unit: 'lb' });
    expect((await read()).bodyWeight.dots).toEqual([{ date: '2026-03-19', value: 171 }]);
  });
});

it('has the average visit to each place, longest first, without imported workouts and deleted gyms', async () => {
  await test.store.put('gyms', { ...HOME });
  await test.store.put('gyms', { id: 'gone', name: 'Gone' });
  await past('2026-03-01 18:00', [{}], { minutes: 40 });
  await past('2026-03-02 18:00', [{}], { minutes: 51 });
  await past('2026-03-03 18:00', [{}], { minutes: 62, gym_id: 'gymB' });
  await past('2026-03-04 18:00', [{}], { minutes: 20, gym_id: 'home' });
  await past('2026-03-05 18:00', [{}], { minutes: 90, gym_id: 'gone' });
  await past('2026-03-06 18:00', [{}], { minutes: 90, gym_id: null });
  await past('2026-03-07 12:00', [{}], { minutes: 0, id: 'fn-w-2026-03-07' });
  await test.store.remove('gyms', 'gone');
  expect((await read()).gyms).toEqual([
    { name: 'Gym B', value: 62, text: '62 min' }, { name: 'Gym A', value: 46, text: '46 min' }, { name: 'Home', value: 20, text: '20 min' },
  ]);
});

it('reads 6,000 sets quickly', async () => {
  await test.db.transaction(async (tx) => {
    for (let w = 0; w < 400; w++) {
      const start = NOW - w * 2 * DAY;
      await tx.run('INSERT INTO workouts (id, updated_at, gym_id, date, started_at, ended_at) VALUES (?, 1, ?, ?, ?, ?)',
        [`w-${w}`, 'gymA', new Date(start).toISOString().slice(0, 10), start, start + 1]);
      await tx.run('INSERT INTO visits (id, updated_at, gym_id, arrived_at) VALUES (?, 1, ?, ?)', [`v-${w}`, 'gymA', start - 600_000]);
      for (let s = 0; s < 15; s++) {
        await tx.run(
          "INSERT INTO sets (id, updated_at, workout_id, exercise_id, position, weight, unit, reps, logged_at) VALUES (?, 1, ?, ?, ?, 100, 'lb', 8, ?)",
          [`w-${w}-${s}`, `w-${w}`, s % 2 ? 'bench' : 'squat', s, start]);
      }
    }
  });
  const from = performance.now();
  expect((await read()).progress!.points).toHaveLength(12);
  expect(performance.now() - from).toBeLessThan(2000);
});
