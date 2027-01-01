import { beforeEach, describe, expect, it } from 'vitest';
import { monthPlaces, readCalendar } from './calendar';
import type { CalendarDay, Month } from './calendar';
import { startWorkout } from './home';
import { addSet, at, openTestStore, pastWorkout, ZONE } from './testStore';
import type { TestStore } from './testStore';

// 2026-03-05 is a Thursday.
const NOW = at('2026-03-05 18:00');

let test: TestStore;

/** A workout that is over, with a set of each exercise. */
async function past(when: string, exercises: string[], imported = false): Promise<void> {
  const time = at(when);
  const id = await test.store.put('workouts', {
    ...(imported && { id: `fn-${when}` }), date: when.slice(0, 10), started_at: time, ended_at: time + 1,
  });
  for (const [position, exercise] of exercises.entries()) {
    await test.store.put('sets', { workout_id: id, exercise_id: exercise, position, weight: 100, unit: 'lb', reps: 8, logged_at: time });
  }
}

const read = (now = NOW) => readCalendar(test.store, now, ZONE);
const dayOf = (months: Month[], date: string): CalendarDay =>
  months.flatMap(({ weeks }) => weeks.flat()).find((day) => day?.date === date)!;
const numbers = ({ weeks }: Month) => weeks.map((week) => week.map((day) => day?.day ?? 0));

beforeEach(async () => {
  test = await openTestStore(NOW);
  const muscles = {
    bench: ['chest'], row: ['lats'], squat: ['quadriceps'], press: ['shoulders'], curl: ['biceps'], dip: ['triceps', 'chest'],
    crunch: ['abdominals'], unknown: [],
  };
  for (const [id, primary] of Object.entries(muscles)) {
    await test.store.put('exercises', {
      id, name: id, kind: 'barbell', everywhere: 1, primary_muscles: JSON.stringify(primary), secondary_muscles: '["glutes"]',
    });
  }
});

describe('the months', () => {
  it('go from the first workout to this month, without leaving one out', async () => {
    await past('2025-11-20 18:00', ['bench']);
    await past('2026-01-02 18:00', ['bench']);
    await past('2026-01-02 20:00', ['bench']);
    expect((await read()).map(({ key, title, count }) => [key, title, count])).toEqual([
      ['2025-11', 'November 2025', '1 workout'], ['2025-12', 'December 2025', 'No workouts'],
      ['2026-01', 'January 2026', '2 workouts'], ['2026-02', 'February', 'No workouts'], ['2026-03', 'March', 'No workouts yet'],
    ]);
  });

  it('are none without a workout, or with one that has no sets', async () => {
    await past('2026-01-02 18:00', []);
    expect(await read()).toEqual([]);
  });

  it('have weeks that start on Sunday, with every day once', async () => {
    await past('2026-02-02 18:00', ['bench']);
    const [february, march] = await read();
    // It starts on a Sunday and fills four weeks.
    expect(numbers(february)).toEqual([0, 7, 14, 21].map((before) => [1, 2, 3, 4, 5, 6, 7].map((day) => before + day)));
    expect(numbers(march)).toHaveLength(5);
    expect(numbers(march).at(-1)).toEqual([29, 30, 31, 0, 0, 0, 0]);
  });

  it('can start on any day, and have six weeks or a leap day', async () => {
    await past('2024-02-10 18:00', ['bench']);
    const months = await read();
    const weeksOf = (key: string) => numbers(months.find((month) => month.key === key)!);
    expect(weeksOf('2024-02')[0]).toEqual([0, 0, 0, 0, 1, 2, 3]);
    expect(weeksOf('2024-02').at(-1)).toEqual([25, 26, 27, 28, 29, 0, 0]);
    expect(weeksOf('2025-03')).toHaveLength(6);
  });
});

describe('a day', () => {
  it('has the groups of its main muscles, always in the same order', async () => {
    await past('2026-03-02 09:00', ['curl', 'squat', 'dip']);
    await past('2026-03-02 18:00', ['press', 'row', 'row']);
    await past('2026-03-03 18:00', ['press']);
    const months = await read();
    expect(dayOf(months, '2026-03-02').groups).toEqual(['Chest', 'Back', 'Legs', 'Shoulders', 'Arms']);
    expect(dayOf(months, '2026-03-03').groups).toEqual(['Shoulders']);
  });

  it('is there without groups when those are not known, or the exercise was deleted', async () => {
    await past('2026-03-01 18:00', ['unknown']);
    await past('2026-03-02 18:00', ['crunch']);
    await past('2026-03-03 18:00', ['bench']);
    await test.store.remove('exercises', 'bench');
    const months = await read();
    for (const date of ['2026-03-01', '2026-03-02', '2026-03-03']) expect(dayOf(months, date).groups).toEqual([]);
    expect(dayOf(months, '2026-03-04').groups).toBeNull();
  });

  it('is read out as its date and its groups, and a quiet one not at all', async () => {
    await past('2025-12-29 18:00', ['bench', 'curl', 'press']);
    await past('2026-03-01 18:00', ['unknown']);
    await past('2026-03-02 09:00', ['bench']);
    await past('2026-03-02 18:00', ['bench']);
    const months = await read();
    const label = (date: string) => dayOf(months, date).label;
    expect(label('2025-12-29')).toBe('Mon, Dec 29, 2025, chest, shoulders and arms');
    expect(label('2026-03-01')).toBe('Sun, Mar 1, workout');
    expect(label('2026-03-02')).toBe('Mon, Mar 2, 2 workouts, chest');
    expect(label('2026-03-03')).toBeNull();
    expect(label('2026-03-05')).toBe('Today, no workout yet');
    await past('2026-03-05 09:00', ['bench']);
    expect(dayOf(await read(), '2026-03-05').label).toBe('Today, chest');
  });

  it('is before, today or to come', async () => {
    await past('2026-03-02 18:00', ['bench']);
    const months = await read();
    expect(['2026-03-04', '2026-03-05', '2026-03-06'].map((date) => dayOf(months, date).when)).toEqual(['before', 'today', 'later']);
  });

  it('counts the workout going on once it has a set, as the 12 weeks do', async () => {
    const workoutId = await startWorkout(test.store, NOW, ZONE);
    expect(await read()).toEqual([]);
    await addSet(test.store, workoutId, NOW);
    const months = await read();
    expect([months[0].count, dayOf(months, '2026-03-05').groups]).toEqual(['1 workout', ['Chest']]);
  });

  it('dated tomorrow, after travelling west, is today', async () => {
    await past('2026-04-01 01:00', ['bench']);
    const months = await read(at('2026-03-31 22:00'));
    expect(months.map(({ key }) => key)).toEqual(['2026-03']);
    expect(dayOf(months, '2026-03-31').groups).toEqual(['Chest']);
  });

  it('has an imported workout too', async () => {
    await past('2026-03-02 12:00', ['bench'], true);
    expect(dayOf(await read(), '2026-03-02').groups).toEqual(['Chest']);
  });
});

it('has the place of each month before it is drawn', async () => {
  await pastWorkout(test, '2026-01-10');
  // Five weeks, four and five.
  expect(monthPlaces(await read(), { top: 12, title: 40, week: 50 })).toEqual([
    { length: 290, offset: 12 }, { length: 240, offset: 302 }, { length: 290, offset: 542 },
  ]);
});

it('reads five years of workouts quickly', async () => {
  await test.db.transaction(async (tx) => {
    for (let w = 0; w < 900; w++) {
      const start = at('2021-03-08 18:00') + w * 2 * 86_400_000;
      const date = new Date(start).toISOString().slice(0, 10);
      await tx.run('INSERT INTO workouts (id, updated_at, date, started_at, ended_at) VALUES (?, 1, ?, ?, ?)', [`w${w}`, date, start, start + 1]);
      for (let s = 0; s < 18; s++) {
        await tx.run(
          "INSERT INTO sets (id, updated_at, workout_id, exercise_id, position, weight, unit, reps, logged_at) VALUES (?, 1, ?, ?, ?, 100, 'lb', 8, ?)",
          [`w${w}-${s}`, `w${w}`, ['bench', 'row', 'squat'][s % 3], s, start]);
      }
    }
  });
  const from = performance.now();
  const months = await read();
  expect(performance.now() - from).toBeLessThan(2000);
  expect(months).toHaveLength(61);
  expect(months.flatMap(({ weeks }) => weeks.flat()).filter((day) => day?.groups)).toHaveLength(900);
});
