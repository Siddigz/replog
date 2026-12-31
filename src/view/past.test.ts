import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME } from '../core/home';
import type { Kind } from '../core/types';
import type { SqlValue } from '../data/db';
import { readExercise } from './exercise';
import { readHome, startWorkout } from './home';
import { dayAt, dayTarget, deletePastSet, editPastSet, readDay, readPast, undoPastDelete } from './past';
import type { PastDay } from './past';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { readWorkout } from './workout';

// 2026-03-05 is a Thursday.
const NOW = at('2026-03-05 18:00');
const MINUTE = 60_000;

let test: TestStore;

interface SetGiven { exercise?: string; machine?: string; weight?: number; unit?: 'lb' | 'kg'; reps?: number | null; seconds?: number }

/** A workout that is over. Its id is what `id` says, and its sets are `<id>-0`, `<id>-1` and so on. */
async function past(
  id: string, when: string, sets: SetGiven[], { minutes = 60, ...more }: { minutes?: number } & Record<string, SqlValue> = {},
): Promise<void> {
  const start = at(when);
  await test.store.put('workouts', {
    id, gym_id: 'gymA', date: when.slice(0, 10), started_at: start, ended_at: start + minutes * MINUTE, ...more,
  });
  for (const [position, { exercise = 'bench', machine = null, weight = 100, unit = 'lb', reps = 8, seconds = null }] of sets.entries()) {
    await test.store.put('sets', {
      id: `${id}-${position}`, workout_id: id, exercise_id: exercise, machine_id: machine, position, weight, unit,
      reps: seconds === null ? reps : null, seconds, logged_at: start + position * MINUTE,
    });
  }
}

const exercise = (id: string, kind: Kind, more: Record<string, SqlValue> = {}) =>
  test.store.put('exercises', { id, name: id, kind, everywhere: 1, primary_muscles: '["chest"]', ...more });
const day = (date: string, workoutId?: string, now = NOW): Promise<PastDay> => readDay(test.store, { date, workoutId }, now, ZONE);
/** Each set stays on one line, and the line can break between them. */
const solid = (sets: string) => sets.replaceAll(' ', '\u00a0').replaceAll(',\u00a0', ', ');
const list = (limit = 30) => readPast(test.store, { limit }, NOW, ZONE);

beforeEach(async () => {
  test = await openTestStore(NOW);
  await test.store.put('gyms', { id: 'gymA', name: 'Gym A' });
  await test.store.put('gyms', { id: 'gymB', name: 'Gym B' });
  await exercise('squat', 'barbell');
  await exercise('press', 'machine');
});

describe('a day', () => {
  it('has the place, how long and each exercise with its sets', async () => {
    await past('w', '2026-03-02 18:00', [{ weight: 95 }, { weight: 100 }, { exercise: 'squat', weight: 60, unit: 'kg' }], { focus: 'push', minutes: 58 });
    const { title, workouts } = await day('2026-03-02');
    expect(title).toBe('Mon, Mar 2');
    expect(workouts).toMatchObject([{ id: 'w', place: 'Push day at Gym A', minutes: 58 }]);
    expect(workouts[0].exercises.map((one) => [one.title, one.sets.map(({ text }) => text)])).toEqual([
      ['Bench', ['95 × 8', '100 × 8']], ['squat', ['60 × 8']],
    ]);
    // Minus stops at the bar, in the unit of the set.
    expect(workouts[0].exercises.map(({ sets }) => sets[0].least)).toEqual([45, 20]);
  });

  it('can have two workouts, in the order done, or the one that was chosen', async () => {
    await test.store.put('gyms', { ...HOME });
    await past('late', '2026-03-02 20:00', [{}], { gym_id: 'home' });
    await past('early', '2026-03-02 09:00', [{}]);
    expect((await day('2026-03-02')).workouts.map(({ place }) => place)).toEqual(['Workout at Gym A', 'Workout at home']);
    expect((await day('2026-03-02', 'late')).workouts.map(({ id }) => id)).toEqual(['late']);
  });

  it('an imported one has no length, since its times are made up', async () => {
    await past('fn-w-2025-11-06', '2025-11-06 12:00', [{}], { gym_id: null, minutes: 1 });
    const { title, workouts } = await day('2025-11-06');
    expect(title).toBe('Thu, Nov 6, 2025');
    expect(workouts).toMatchObject([{ place: 'Workout, imported', minutes: null }]);
  });

  it('marks what was a record then, not what would be one now', async () => {
    await past('first', '2026-02-01 18:00', [{ weight: 100 }]);
    await past('morning', '2026-02-08 09:00', [{ weight: 105 }]);
    await past('evening', '2026-02-08 18:00', [{ weight: 105 }, { weight: 110 }]);
    await past('last', '2026-02-15 18:00', [{ weight: 200 }]);
    const records = (await day('2026-02-08')).workouts.map(({ exercises }) => exercises[0].sets.map(({ record }) => record));
    expect(records).toEqual([[true], [false, true]]);
    expect((await day('2026-02-01')).workouts[0].exercises[0].sets[0].record).toBe(false);
  });

  it('compares a hold with earlier ones only', async () => {
    await exercise('hang', 'bodyweight', { measure: 'time' });
    await past('a', '2026-02-01 18:00', [{ exercise: 'hang', weight: 0, seconds: 30 }]);
    await past('b', '2026-02-08 18:00', [{ exercise: 'hang', weight: 0, seconds: 40 }]);
    await past('c', '2026-02-15 18:00', [{ exercise: 'hang', weight: 0, seconds: 90 }]);
    expect((await day('2026-02-08')).workouts[0].exercises[0].sets).toMatchObject([{ text: '40 s', record: true }]);
  });

  it('shows a deleted exercise, whose sets can still be corrected', async () => {
    await past('w', '2026-03-02 18:00', [{ exercise: 'squat', weight: 100 }]);
    await test.store.remove('exercises', 'squat');
    expect((await day('2026-03-02')).workouts[0].exercises).toMatchObject([
      { title: 'Deleted exercise', isDeleted: true, setup: { unit: 'lb', step: 5 }, sets: [{ text: '100 × 8', least: 0 }] },
    ]);
  });

  it('without a workout is empty', async () => {
    expect((await day('2026-03-02')).workouts).toEqual([]);
  });

  it('dated tomorrow, after travelling west, is today', async () => {
    await past('w', '2026-03-06 01:00', [{}]);
    expect((await day('2026-03-05')).workouts).toHaveLength(1);
  });
});

describe('correcting an earlier workout', () => {
  beforeEach(async () => {
    await past('old', '2026-02-20 18:00', [{ weight: 100 }]);
    await past('w', '2026-02-26 18:00', [{ weight: 200, reps: 8 }]);
  });
  const during = async () => {
    const workoutId = await startWorkout(test.store, NOW, ZONE);
    return (await readExercise(test.store, { exerciseId: 'bench', machineId: null, workoutId }, NOW, ZONE))!;
  };

  it('changes records, last time and what is suggested', async () => {
    const before = await during();
    expect([before.rows[0].last, before.suggestion]).toEqual(['200 × 8', { weight: 200, reps: 9 }]);
    expect(await editPastSet(test.store, { workoutId: 'w', setId: 'w-0', weight: 90, reps: 10, seconds: null })).toBe('done');
    const after = await during();
    expect([after.rows[0].last, after.suggestion]).toEqual(['90 × 10', { weight: 90, reps: 11 }]);
    expect(after.bests).toMatchObject({ rows: expect.arrayContaining([expect.objectContaining({ reps: 8, weight: 100, date: 'Feb 20' })]) });
    // More reps than ever at 90 or heavier.
    expect((await day('2026-02-26')).workouts[0].exercises[0].sets[0].record).toBe(true);
  });

  it('does not reopen or lengthen it, or change when the set was logged', async () => {
    const rows = async () => [await test.store.get('workouts', 'w'), (await test.store.setsOf('w'))[0].logged_at];
    const before = await rows();
    await editPastSet(test.store, { workoutId: 'w', setId: 'w-0', weight: 90, reps: 10, seconds: null });
    await deletePastSet(test.store, 'w-0');
    await undoPastDelete(test.store, 'w-0');
    expect(await rows()).toEqual(before);
    expect(await test.store.openWorkout()).toBeNull();
  });

  it('refuses what is not a set, and a set that is gone', async () => {
    const edit = (weight: number, reps: number) => editPastSet(test.store, { workoutId: 'w', setId: 'w-0', weight, reps, seconds: null });
    await expect(edit(90, 0)).rejects.toThrow('Not a set');
    await expect(edit(-1, 5)).rejects.toThrow('Not a set');
    expect(await deletePastSet(test.store, 'w-0')).toBe('done');
    expect(await deletePastSet(test.store, 'w-0')).toBe('gone');
    expect(await edit(90, 5)).toBe('gone');
  });

  it('deleting the last set leaves no workout anywhere, and Undo brings it back', async () => {
    const trained = async () => (await readHome(test.store, NOW, ZONE)).weeks.flat().filter((one) => one.trained).map(({ date }) => date);
    const before = [await list(), await day('2026-02-26'), await trained()];
    await deletePastSet(test.store, 'w-0');
    expect((await list()).rows.map(({ workoutId }) => workoutId)).toEqual(['old']);
    expect((await day('2026-02-26')).workouts).toEqual([]);
    expect(await trained()).toEqual(['2026-02-20']);
    await undoPastDelete(test.store, 'w-0');
    expect([await list(), await day('2026-02-26'), await trained()]).toEqual(before);
  });

  it('Undo does nothing once the import of the set was removed', async () => {
    await deletePastSet(test.store, 'w-0');
    await test.db.run("DELETE FROM sets WHERE id = 'w-0'");
    await undoPastDelete(test.store, 'w-0');
    expect(await test.db.all("SELECT id FROM sets WHERE id = 'w-0'")).toEqual([]);
  });
});

describe('help on a pull-up', () => {
  beforeEach(() => exercise('Pullups', 'bodyweight'));
  const pull = (weight: number, reps = 8, unit: 'lb' | 'kg' = 'lb') => ({ exercise: 'Pullups', weight, reps, unit });

  it('is in words on its day, and a set to correct has the choice, from what was done up to then', async () => {
    await past('a', '2026-02-20 18:00', [pull(25, 5)]);
    await past('b', '2026-02-24 18:00', [pull(-50, 10), pull(0, 6)]);
    await past('c', '2026-02-26 18:00', [pull(35, 5)]);
    const [{ exercises: [{ sets }] }] = (await day('2026-02-24')).workouts;
    expect(sets.map(({ text, load }) => [text, load])).toEqual([['Help 50 lb × 10', 'Help 50 lb'], ['Body weight × 6', 'Body weight']]);
    expect(sets.map(({ sides }) => sides)).toEqual([
      { start: 'help', other: { weight: 25, reps: 5 } }, { start: 'help', other: { weight: 25, reps: 5 } },
    ]);
    await past('d', '2026-02-27 18:00', [{}]);
    expect((await day('2026-02-27')).workouts[0].exercises[0].sets[0].sides).toBeNull();
  });

  it('gives the other side in the unit of the set', async () => {
    await past('a', '2026-02-20 18:00', [pull(-20, 8, 'kg')]);
    await past('b', '2026-02-24 18:00', [pull(25, 5)]);
    expect((await day('2026-02-24')).workouts[0].exercises[0].sets[0].sides).toEqual({ start: 'added', other: { weight: -45, reps: 8 } });
  });

  it('can be corrected to and from, and is refused for any other exercise', async () => {
    await past('a', '2026-02-20 18:00', [pull(50), { exercise: 'bench' }]);
    const edit = (setId: string, weight: number) => editPastSet(test.store, { workoutId: 'a', setId, weight, reps: 8, seconds: null });
    expect(await edit('a-0', -50)).toBe('done');
    expect((await day('2026-02-20')).workouts[0].exercises[0].sets[0].text).toBe('Help 50 lb × 8');
    await expect(edit('a-1', -50)).rejects.toThrow('Not a set');
    expect(await edit('gone', -50)).toBe('gone');
  });

  it('is in words in the list of its workouts, in one unit', async () => {
    await past('a', '2026-02-20 18:00', [pull(-20, 8, 'kg'), pull(0, 5), pull(25, 3)]);
    const { rows } = await readPast(test.store, { limit: 30, of: { exerciseId: 'Pullups', machineId: null } }, NOW, ZONE);
    expect(rows[0].what).toBe(solid('Help 44.1 lb × 8, Body weight × 5, +25 lb × 3'));
  });
});

describe('the list', () => {
  it('has every workout that is over, newest first, with the place, how long and what was done', async () => {
    await past('fn-w-2025-11-06', '2025-11-06 12:00', [{}], { gym_id: null });
    await past('morning', '2026-03-02 09:00', [{ exercise: 'squat' }, {}, { exercise: 'squat' }], { focus: 'legs', minutes: 41 });
    await past('evening', '2026-03-02 18:00', [{}], { gym_id: 'gymB' });
    await past('empty', '2026-03-03 18:00', []);
    const open = await startWorkout(test.store, NOW, ZONE);
    await test.store.logSet({ workoutId: open, exerciseId: 'bench', machineId: null, weight: 1, unit: 'lb', reps: 1, seconds: null, suggestedReps: null });
    expect(await list()).toEqual({
      title: 'All workouts', hasMore: false,
      rows: [
        { workoutId: 'evening', date: '2026-03-02', title: 'Mon, Mar 2', place: 'Workout at Gym B, 60 min', what: 'Bench' },
        { workoutId: 'morning', date: '2026-03-02', title: 'Mon, Mar 2', place: 'Leg day at Gym A, 41 min', what: 'squat, Bench' },
        { workoutId: 'fn-w-2025-11-06', date: '2025-11-06', title: 'Thu, Nov 6, 2025', place: 'Workout, imported', what: 'Bench' },
      ],
    });
  });

  it('comes in parts', async () => {
    for (const date of ['2026-01-01', '2026-01-02', '2026-01-03']) await past(date, `${date} 18:00`, [{}]);
    const first = await list(2);
    expect([first.rows.map(({ workoutId }) => workoutId), first.hasMore]).toEqual([['2026-01-03', '2026-01-02'], true]);
    expect([(await list(3)).rows.length, (await list(3)).hasMore]).toEqual([3, false]);
  });

  it('of one exercise has its sets in each workout, without the one going on', async () => {
    await past('a', '2026-02-01 18:00', [{ weight: 90 }, { exercise: 'squat' }, { weight: 100, reps: 6 }]);
    await past('b', '2026-02-08 18:00', [{ exercise: 'squat' }]);
    await past('c', '2026-02-15 18:00', [{ weight: 50, unit: 'kg' }]);
    const { title, rows, hasMore } = await readPast(test.store, { limit: 1, of: { exerciseId: 'bench', machineId: null } }, NOW, ZONE);
    expect([title, hasMore, rows.map(({ workoutId, what }) => [workoutId, what])]).toEqual(['Bench', true, [['c', solid('110.2 × 8')]]]);
    const all = await readPast(test.store, { limit: 9, of: { exerciseId: 'bench', machineId: null } }, NOW, ZONE);
    expect(all.rows.map(({ workoutId, what }) => [workoutId, what])).toEqual([['c', solid('110.2 × 8')], ['a', solid('90 × 8, 100 × 6')]]);
  });

  it('of a machine has only what was done on it, and on those joined with it', async () => {
    for (const id of ['m', 'n', 'joined']) await test.store.put('machines', { id, exercise_id: 'press', name: `Press ${id}` });
    await test.store.mergeMachines('joined', 'm');
    await past('a', '2026-02-01 18:00', [{ exercise: 'press', machine: 'm', weight: 50 }, { exercise: 'press', machine: 'n', weight: 60 }]);
    await past('b', '2026-02-08 18:00', [{ exercise: 'press', machine: 'n' }]);
    await past('c', '2026-02-15 18:00', [{ exercise: 'press', machine: 'joined', weight: 55 }]);
    const { title, rows } = await readPast(test.store, { limit: 9, of: { exerciseId: 'press', machineId: 'm' } }, NOW, ZONE);
    expect([title, rows.map(({ workoutId, what }) => [workoutId, what])]).toEqual(['Press m', [['c', solid('55 × 8')], ['a', solid('50 × 8')]]]);
  });

  it('of one exercise reads the sets of all of them at once', async () => {
    for (const date of ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']) await past(date, `${date} 18:00`, [{}]);
    const all = vi.spyOn(test.db, 'all');
    const reads = async (limit: number) => {
      all.mockClear();
      await readPast(test.store, { limit, of: { exerciseId: 'bench', machineId: null } }, NOW, ZONE);
      return all.mock.calls.length;
    };
    const one = await reads(1);
    expect(one).toBeGreaterThan(0);
    expect(await reads(4)).toBe(one);
  });
});

describe('the name of a workout without a type', () => {
  const PUSH = [{ weight: 100 }, { exercise: 'overhead' }, { exercise: 'dip' }];
  const place = async (id: string) => {
    const { date } = (await test.store.get<{ date: string }>('workouts', id))!;
    const { rows } = await list();
    const sessions = await readPast(test.store, { limit: 30, of: { exerciseId: 'overhead', machineId: null } }, NOW, ZONE);
    const names = [
      (await day(date, id)).workouts[0].place, rows.find(({ workoutId }) => workoutId === id)!.place.replace(/, \d+ min$/, ''),
      sessions.rows.find(({ workoutId }) => workoutId === id)!.place.replace(/, \d+ min$/, ''),
    ];
    expect(new Set(names).size).toBe(1);
    return names[0];
  };

  beforeEach(async () => {
    await exercise('bench', 'barbell');
    await exercise('overhead', 'barbell', { primary_muscles: '["shoulders"]' });
    await exercise('dip', 'bodyweight', { primary_muscles: '["triceps"]' });
    await exercise('squat', 'barbell', { primary_muscles: '["quadriceps"]' });
  });

  it('comes from what was done, on the day and in both lists', async () => {
    await past('w', '2026-03-02 18:00', PUSH);
    expect(await place('w')).toBe('Push day at Gym A');
    await past('home', '2026-03-01 18:00', PUSH, { gym_id: HOME.id });
    expect(await place('home')).toBe('Push day at home');
    await past('mixed', '2026-02-28 18:00', [{}, { exercise: 'overhead' }, { exercise: 'squat' }]);
    expect(await place('mixed')).toBe('Workout at Gym A');
  });

  it('also for an imported one', async () => {
    await past('fn-w-2025-11-06', '2025-11-06 12:00', PUSH, { gym_id: null });
    expect(await place('fn-w-2025-11-06')).toBe('Push day, imported');
  });

  it('is the type that was chosen, whatever was done', async () => {
    await past('w', '2026-03-02 18:00', PUSH, { focus: 'legs' });
    expect(await place('w')).toBe('Leg day at Gym A');
  });

  it('follows a correction of the sets, and is not stored', async () => {
    await past('w', '2026-03-02 18:00', [...PUSH, { exercise: 'squat' }]);
    expect(await place('w')).toBe('Workout at Gym A');
    await deletePastSet(test.store, 'w-3');
    expect(await place('w')).toBe('Push day at Gym A');
    expect((await test.store.get<{ focus: string | null }>('workouts', 'w'))!.focus ?? null).toBeNull();
  });

  it('counts an exercise on two machines once', async () => {
    for (const id of ['m', 'n']) await test.store.put('machines', { id, exercise_id: 'press', name: `Press ${id}` });
    await past('w', '2026-03-02 18:00', [{ exercise: 'press', machine: 'm' }, { exercise: 'press', machine: 'n' }, { exercise: 'overhead' }]);
    expect(await place('w')).toBe('Workout at Gym A');
  });
});

describe('what a tap on the map opens', () => {
  // Days of 20 with 4 between them: the middle of the first is at 10.
  const SIZE = { width: 12 * 24 - 4, cell: 20, gap: 4 };
  const weeksWith = async () => (await readHome(test.store, NOW, ZONE)).weeks;
  const middle = (week: number, weekday: number) => ({ x: 10 + week * 24, y: 10 + weekday * 24 });

  it('the closest day with a workout, within a thumb of the touch', async () => {
    // The Monday and the Wednesday of the last week but one.
    await past('a', '2026-02-23 18:00', [{}]);
    await past('b', '2026-02-25 18:00', [{}]);
    const weeks = await weeksWith();
    const tap = (x: number, y: number) => dayAt(weeks, { x, y }, SIZE);
    const { x, y } = middle(10, 1);
    expect(tap(x, y)).toBe('2026-02-23');
    expect(tap(x + 20, y)).toBe('2026-02-23');
    expect(tap(x, y + 23)).toBe('2026-02-23');
    expect(tap(x, y + 26)).toBe('2026-02-25');
    expect(tap(x - 60, y)).toBeNull();
    // The middle of the day beside it, which has none.
    expect(tap(x + 24, y)).toBeNull();
  });

  it('opens the day, or the workout going on when that is all there is', async () => {
    await past('a', '2026-03-02 18:00', [{}]);
    const target = (date: string) => dayTarget(test.store, date, NOW, ZONE);
    expect(await target('2026-03-02')).toEqual({ date: '2026-03-02' });
    const workoutId = await startWorkout(test.store, NOW, ZONE);
    await test.store.logSet({ workoutId, exerciseId: 'bench', machineId: null, weight: 1, unit: 'lb', reps: 1, seconds: null, suggestedReps: null });
    expect(await target('2026-03-05')).toEqual({ workoutId });
    await past('b', '2026-03-05 09:00', [{}]);
    expect(await target('2026-03-05')).toEqual({ date: '2026-03-05' });
  });

  it('ends one that was left open first', async () => {
    const workoutId = await startWorkout(test.store, NOW, ZONE);
    await test.store.logSet({ workoutId, exerciseId: 'bench', machineId: null, weight: 1, unit: 'lb', reps: 1, seconds: null, suggestedReps: null });
    const later = NOW + 5 * 60 * MINUTE;
    expect(await dayTarget(test.store, '2026-03-05', later, ZONE)).toEqual({ date: '2026-03-05' });
    expect(await readWorkout(test.store, workoutId, later, ZONE)).toBeNull();
  });
});

it('reads a part of 6,000 sets quickly', async () => {
  await test.db.transaction(async (tx) => {
    for (let w = 0; w < 400; w++) {
      const start = at('2024-01-01 18:00') + w * 2 * 24 * 60 * MINUTE;
      const date = new Date(start).toISOString().slice(0, 10);
      await tx.run('INSERT INTO workouts (id, updated_at, gym_id, date, started_at, ended_at) VALUES (?, 1, ?, ?, ?, ?)', [`w${w}`, 'gymA', date, start, start + 1]);
      for (let s = 0; s < 15; s++) {
        await tx.run(
          "INSERT INTO sets (id, updated_at, workout_id, exercise_id, position, weight, unit, reps, logged_at) VALUES (?, 1, ?, ?, ?, 100, 'lb', 8, ?)",
          [`w${w}-${s}`, `w${w}`, s % 2 ? 'bench' : 'squat', s, start]);
      }
    }
  });
  const from = performance.now();
  expect((await list(30)).rows).toHaveLength(30);
  expect(performance.now() - from).toBeLessThan(2000);
});
