// The usual size of a workout, and the sets of a week, as the screen of a workout gets them. Made-up data.
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '../core/dates';
import type { Focus } from '../core/groups';
import { HOME } from '../core/home';
import type { FitnotesData } from '../data/fitnotes';
import { readProgress } from '../data/importProgress';
import { readNextStart } from './next';
import { paceText } from './pace';
import { readLibrary, importOne, importReviewed, nothingYet, saveAnswers, saveProgress } from './review';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { readWorkout } from './workout';

const NOW = at('2026-06-05 18:00');
const TODAY = '2026-06-05';
const [BENCH, SQUAT, ROW, PRESS, CURL, PUSHDOWN] = [
  'Barbell_Bench_Press_-_Medium_Grip', 'Barbell_Squat', 'Bent_Over_Barbell_Row', 'Dumbbell_Shoulder_Press', 'Barbell_Curl', 'Dips_-_Triceps_Version',
];
const SIX = [BENCH, SQUAT, ROW, PRESS, CURL, PUSHDOWN];

let test: TestStore;
let id: string;
let count = 0;

const put = async (workoutId: string, exerciseId: string, sets: number, date: string) => {
  for (let i = 0; i < sets; i++) {
    await test.store.put('sets', { id: `s${++count}`, workout_id: workoutId, exercise_id: exerciseId, position: count, weight: 50, unit: 'lb', reps: 8, logged_at: at(`${date} 18:10`) });
  }
};
async function past(daysAgo: number, exercises: string[], { gymId = 'gymA' as string | null, focus = null as Focus | null, sets = 3, isOpen = false } = {}): Promise<string> {
  const date = addDays(TODAY, -daysAgo);
  const workoutId = `w${++count}`;
  await test.store.put('workouts', { id: workoutId, gym_id: gymId, date, started_at: at(`${date} 18:00`), ended_at: isOpen ? null : at(`${date} 19:00`), focus });
  for (const one of exercises) await put(workoutId, one, sets, date);
  return workoutId;
}
const read = async (workoutId = id) => (await readWorkout(test.store, workoutId, NOW, ZONE))!;
const line = async (workoutId = id) => (await read(workoutId)).pace;

beforeEach(async () => {
  test = await openTestStore(NOW);
  await test.store.seedLibrary();
  await test.store.put('gyms', { id: 'gymA', name: 'Gym A' });
  id = await past(0, [], { isOpen: true });
});

describe('the words', () => {
  it('of all workouts', () => {
    const all = { size: 6, kind: null };
    expect([0, 1, 5, 6, 9].map((done) => paceText(done, all))).toEqual([
      'You usually do 6 exercises', '1 done, you usually do 6', '5 done, you usually do 6', 'That’s your usual workout', 'That’s your usual workout',
    ]);
    expect(paceText(0, { size: 1, kind: null })).toBe('You usually do 1 exercise');
    expect(paceText(3, null)).toBeNull();
  });

  it.each<[Focus, string]>([
    ['push', 'push day'], ['pull', 'pull day'], ['legs', 'leg day'], ['upper', 'upper body day'], ['arms', 'arm day'], ['core', 'core day'], ['full', 'full body day'],
  ])('of %s days', (kind, day) => {
    expect([0, 4, 7].map((done) => paceText(done, { size: 7, kind }))).toEqual([
      `You usually do 7 on ${day}s`, `4 done, usually 7 on ${day}s`, `That’s your usual ${day}`,
    ]);
  });
});

describe('the usual size', () => {
  it('follows what is logged and deleted, and takes nothing away', async () => {
    for (const day of [3, 6, 9, 12]) await past(day, SIX.slice(0, 2));
    expect(await line()).toBe('You usually do 2 exercises');
    await put(id, BENCH, 3, TODAY);
    expect(await line()).toBe('1 done, you usually do 2');
    await put(id, SQUAT, 1, TODAY);
    expect(await line()).toBe('That’s your usual workout');
    expect((await read()).next.length).toBeGreaterThan(0);
    await test.store.remove('sets', `s${count}`);
    expect(await line()).toBe('1 done, you usually do 2');
  });

  it('counts an exercise on two machines once, and nothing of this workout or one left open', async () => {
    for (const day of [3, 6, 9]) await past(day, SIX);
    await put(id, BENCH, 3, TODAY);
    await past(1, SIX, { isOpen: true });
    expect(await line()).toBeNull();
    await past(12, SIX);
    await test.store.put('sets', { id: `s${count}`, machine_id: 'other' });
    expect(await line()).toBe('1 done, you usually do 6');
  });

  it('goes by the day that was chosen, and by Home at Home', async () => {
    for (const day of [3, 6, 9, 12]) await past(day, SIX);
    for (const day of [4, 7, 10, 13]) await past(day, [BENCH, PRESS, PUSHDOWN], { focus: 'push' });
    const home = await past(0, [], { gymId: HOME.id, isOpen: true });
    expect(await line(home)).toBeNull();
    await test.store.put('workouts', { id, focus: 'push' });
    expect(await line()).toBe('You usually do 3 on push days');
    for (const day of [5, 8, 11, 14]) await past(day, [BENCH, CURL], { gymId: HOME.id });
    expect(await line(home)).toBe('You usually do 2 exercises');
    expect(await line()).toBe('You usually do 3 on push days');
  });

  it('with Any goes by the kind that today turns out to be, and back when an exercise is taken out', async () => {
    const push = [BENCH, 'Dumbbell_Bench_Press', 'Incline_Dumbbell_Press', PRESS, 'Side_Lateral_Raise', PUSHDOWN, 'Dumbbell_Flyes'];
    const legs = [SQUAT, 'Lying_Leg_Curls', 'Leg_Press', 'Standing_Calf_Raises'];
    for (const day of [3, 7, 10, 14]) await past(day, push);
    for (const day of [4, 8, 11, 15]) await past(day, legs);
    const all = 'You usually do 6 exercises';
    expect(await line()).toBe(all);
    await put(id, BENCH, 3, TODAY);
    await put(id, PRESS, 3, TODAY);
    expect(await line()).toBe('2 done, you usually do 6');
    await put(id, PUSHDOWN, 1, TODAY);
    expect(await line()).toBe('3 done, usually 7 on push days');
    await test.store.remove('sets', `s${count}`);
    expect(await line()).toBe('2 done, you usually do 6');
    await test.store.put('workouts', { id, focus: 'legs' });
    expect(await line()).toBe('2 done, usually 4 on leg days');
  });
});

describe('the sets of the week', () => {
  it('change the order on the screen, and in what a reminder names', async () => {
    for (const day of [5, 12, 19, 26, 33]) await past(day, [BENCH, SQUAT, ROW, PRESS]);
    expect((await read()).next[0].reason).toBe('Chest, 5 days ago');
    await past(5, ['Dumbbell_Bench_Press'], { sets: 4 });
    expect((await read()).next[0].reason).not.toContain('Chest');
    const start = await readNextStart(test.store, 'gymA');
    expect(start.sets!.filter(({ exerciseId }) => exerciseId === 'Dumbbell_Bench_Press')).toMatchObject([{ date: '2026-05-31', sets: 4 }]);
  });

  it('say when one is further up as it had little', async () => {
    for (const day of [5, 12, 19, 26, 33]) await past(day, [BENCH, ROW, ...(day === 5 ? [] : [SQUAT])], { sets: 4 });
    await past(5, [SQUAT], { sets: 1 });
    expect((await read()).next[0]).toMatchObject({ exerciseId: SQUAT, reason: 'Legs, little this week' });
  });
});

describe('an import', () => {
  const NAMES = ['Barbell Bench Press', 'Barbell Squat', 'Barbell Curl'];
  const DAYS = ['2026-05-04', '2026-05-06', '2026-05-11', '2026-05-13', '2026-05-18'];
  const data: FitnotesData = {
    exercises: NAMES.map((name, i) => ({ id: i + 1, name, measure: 'reps', sets: 10 })),
    sets: DAYS.flatMap((date, day) => NAMES.flatMap((_, i) => [0, 1].map((n) => ({ id: day * 10 + i * 2 + n + 1, exerciseId: i + 1, date, weightLb: 40, reps: 10, seconds: null })))),
    bodyWeights: [{ id: 1, date: '2026-05-04', time: '08:00:00', value: 170, unit: 'lb' }],
  };
  const answers = { ...nothingYet, becomes: Object.fromEntries(NAMES.map((name, i) => [`${i + 1}|${name}|reps`, { to: 'library' as const, exerciseId: [BENCH, SQUAT, CURL][i] }])) };
  const save = async () => saveProgress(test.db, data, await readLibrary(test.store), answers);

  it('counts once nothing is left to import, and not before', async () => {
    await importOne(test.db, data, await readLibrary(test.store), answers, 1, ZONE);
    expect(await line()).toBeNull();
    await save();
    expect(await line()).toBeNull();
    expect((await readNextStart(test.store, 'gymA')).sets).toEqual([]);
    for (const one of [2, 3]) await importOne(test.db, data, await readLibrary(test.store), answers, one, ZONE);
    await save();
    // The body weight is still left, which says nothing of a workout.
    expect((await readProgress(test.db))!.left).toBe(1);
    expect(await line()).toBe('You usually do 3 exercises');
    expect((await readNextStart(test.store, 'gymA')).sets).toHaveLength(15);
  });

  it('counts when all of it was imported at once without an answer', async () => {
    const own = await readLibrary(test.store);
    await importReviewed(test.db, data, own, nothingYet, ZONE);
    await saveProgress(test.db, data, own, nothingYet);
    expect(await line()).toBe('You usually do 3 exercises');
  });

  it('does not count when it is not known whether something is left, but the workouts logged here do', async () => {
    // As after a restore, or with an import of an older version.
    await importReviewed(test.db, data, await readLibrary(test.store), answers, ZONE);
    expect(await line()).toBeNull();
    for (const day of [3, 6, 9, 12]) await past(day, SIX);
    expect(await line()).toBe('You usually do 6 exercises');
    await save();
    expect(await line()).toBe('You usually do 3 exercises');
    // The progress is only that of the last file.
    await saveAnswers(test.db, data, answers);
    await saveAnswers(test.db, { ...data, from: 'strong' }, answers);
    expect(await line()).toBe('You usually do 6 exercises');
  });
});

it('is quick with five years of workouts', async () => {
  const exercises = [...SIX, 'Dumbbell_Bench_Press', 'Lying_Leg_Curls', 'Side_Lateral_Raise', 'Hammer_Curls'];
  await test.db.transaction(async (tx) => {
    for (let w = 0; w < 1000; w++) {
      const date = addDays(TODAY, -Math.floor(w * 1.8) - 2);
      const start = at(`${date} 18:00`);
      await tx.run('INSERT INTO workouts (id, updated_at, gym_id, date, started_at, ended_at) VALUES (?, 1, ?, ?, ?, ?)', [`old${w}`, 'gymA', date, start, start + 1]);
      for (let s = 0; s < 20; s++) {
        await tx.run("INSERT INTO sets (id, updated_at, workout_id, exercise_id, position, weight, unit, reps, logged_at) VALUES (?, 1, ?, ?, ?, 100, 'lb', 8, ?)",
          [`old${w}-${s}`, `old${w}`, exercises[(w + Math.floor(s / 4)) % exercises.length], s, start]);
      }
    }
  });
  const from = performance.now();
  expect(await line()).toBe('You usually do 5 exercises');
  expect(performance.now() - from).toBeLessThan(2000);
});
