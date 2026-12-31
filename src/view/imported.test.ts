// What an import from FitNotes means for the screens, through the import itself. Made-up data.
import { beforeEach, describe, expect, it } from 'vitest';
import { HOME } from '../core/home';
import { importFitnotes, removeFitnotes } from '../data/fitnotes';
import type { FitnotesData } from '../data/fitnotes';
import { readExercise } from './exercise';
import { addGym, chooseGym } from './gyms';
import { startWorkout } from './home';
import { suggestedOn } from './help';
import { readReminderPlan } from './reminders';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { endWorkout, readWorkout } from './workout';

const NOW = at('2026-03-05 18:00');

let test: TestStore;
let gym: string;

const set = (id: number, exerciseId: number, date: string, weightLb: number, reps: number) => ({ id, exerciseId, date, weightLb, reps, seconds: null });
const FILE: FitnotesData = {
  exercises: [{ id: 1, name: 'Deadhang', measure: 'reps', sets: 1, home: true }, { id: 2, name: 'Bench', measure: 'reps', sets: 1 }],
  sets: [set(1, 1, '2026-02-10', 0, 8), set(2, 2, '2026-02-12', 100, 8)],
  bodyWeights: [],
};
const importIt = () => importFitnotes(test.db, FILE, new Map([[1, 'hang'], [2, 'bench']]), ZONE, { home: new Set([1]) });

/** What Do next offers in a workout started there now. */
async function offeredAt(gymId: string): Promise<string[]> {
  await chooseGym(test.store, gymId, NOW);
  const id = await startWorkout(test.store, NOW, ZONE);
  const { next } = (await readWorkout(test.store, id, NOW, ZONE))!;
  await endWorkout(test.store, id, NOW);
  await test.store.remove('workouts', id);
  return next.filter(({ isNew }) => !isNew).map(({ exerciseId }) => exerciseId);
}

beforeEach(async () => {
  test = await openTestStore(NOW);
  await test.store.put('exercises', { id: 'bench', primary_muscles: '["chest"]' });
  await test.store.put('exercises', { id: 'hang', name: 'Dead Hang', kind: 'bodyweight', everywhere: 1, primary_muscles: '["lats"]' });
  gym = await addGym(test.store, 'Gym A', NOW);
});

describe('an exercise imported as one done at home', () => {
  const reminders = async () => (await readReminderPlan(test.store, NOW, ZONE, null)).days.map(({ text }) => text).join(' ');

  it('stays away from the gyms and their reminders, also after removing and importing again', async () => {
    for (let i = 0; i < 3; i++) {
      await importIt();
      expect(await offeredAt(HOME.id)).toEqual(['hang']);
      expect(await offeredAt(gym)).toEqual(['bench']);
      expect(await reminders()).not.toContain('Back');
      await removeFitnotes(test.db);
      expect((await test.store.listAt(HOME.id)).added.size).toBe(0);
    }
  });

  it('stays away also when a set logged at Home had put it there before, which is as it was after removing', async () => {
    const workoutId = await test.store.put('workouts', { gym_id: HOME.id, date: '2026-02-01', started_at: 1, ended_at: 2 });
    await test.store.logSet({ workoutId, exerciseId: 'hang', machineId: null, weight: 0, unit: 'lb', reps: 8, seconds: null, suggestedReps: null });
    for (let i = 0; i < 3; i++) {
      await importIt();
      await importIt();
      expect(await offeredAt(gym)).toEqual(['bench']);
      expect(await test.store.listAt(HOME.id)).toMatchObject({ added: new Set(['hang']), imported: new Set(['hang']) });
      await removeFitnotes(test.db);
      expect(await test.store.listAt(HOME.id)).toMatchObject({ added: new Set(['hang']), imported: new Set() });
    }
  });
});

describe('an assisted exercise of FitNotes', () => {
  const data: FitnotesData = {
    exercises: [
      { id: 3, name: 'Assisted Pull Up', measure: 'reps', sets: 2 }, { id: 4, name: 'Pull Up', measure: 'reps', sets: 1 },
      { id: 5, name: 'Dips (assist)', measure: 'reps', sets: 1 }, { id: 6, name: 'Unassisted Chin Up', measure: 'reps', sets: 1 },
      { id: 7, name: 'Assisted Press', measure: 'reps', sets: 1 },
    ],
    sets: [set(3, 3, '2026-02-26', 50, 6), set(4, 3, '2026-02-26', 0, 9), set(5, 4, '2026-02-20', 25, 5), set(6, 5, '2026-02-26', 40, 8), set(7, 6, '2026-02-26', 10, 8), set(8, 7, '2026-02-26', 100, 8)],
    bodyWeights: [],
  };
  const bring = () => importFitnotes(test.db, data, new Map([[3, 'Pullups'], [4, 'Pullups'], [5, 'Dips_-_Triceps_Version'], [6, 'Chin-Up'], [7, 'bench']]), ZONE);
  const weights = async () => (await test.db.all<{ weight: number }>('SELECT weight FROM sets ORDER BY id')).map(({ weight }) => weight);

  it('is one with help, also after removing and importing again', async () => {
    for (const id of ['Pullups', 'Chin-Up', 'Dips_-_Triceps_Version']) {
      await test.store.put('exercises', { id, name: id, kind: 'bodyweight', everywhere: 1, primary_muscles: '["lats"]' });
    }
    for (let i = 0; i < 3; i++) {
      expect(await bring()).toMatchObject({ sets: 6 });
      expect(await weights()).toEqual([-50, 0, 25, -40, 10, 100]);
      // The same file once more finds them as they are.
      expect(await bring()).toMatchObject({ sets: 0, there: 6, differing: 0 });
      const workoutId = await startWorkout(test.store, NOW, ZONE);
      const view = (await readExercise(test.store, { workoutId, exerciseId: 'Pullups', machineId: null }, NOW, ZONE))!;
      expect(view.rows.map(({ last }) => last)).toEqual(['Help 50 lb × 6', 'Body weight × 9']);
      expect(view.sides!.start).toBe('help');
      expect(suggestedOn(view, 'added')).toMatchObject({ weight: 25 });
      await endWorkout(test.store, workoutId, NOW);
      await test.store.remove('workouts', workoutId);
      await removeFitnotes(test.db);
      expect(await weights()).toEqual([]);
    }
  });
});

it('an imported pull-up is one with added weight, or at body weight', async () => {
  await test.store.put('exercises', { id: 'Pullups', name: 'Pull-Up', kind: 'bodyweight', everywhere: 1, primary_muscles: '["lats"]' });
  const data: FitnotesData = {
    exercises: [{ id: 3, name: 'Pull Up', measure: 'reps', sets: 2 }],
    sets: [set(3, 3, '2026-02-26', 25, 6), set(4, 3, '2026-02-26', 0, 9)], bodyWeights: [],
  };
  await importFitnotes(test.db, data, new Map([[3, 'Pullups']]), ZONE);
  const workoutId = await startWorkout(test.store, NOW, ZONE);
  const view = (await readExercise(test.store, { workoutId, exerciseId: 'Pullups', machineId: null }, NOW, ZONE))!;
  expect(view.rows.map(({ last }) => last)).toEqual(['+25 lb × 6', 'Body weight × 9']);
  expect(view.sides!.start).toBe('added');
  expect(suggestedOn(view, 'added')).toMatchObject({ weight: 25, reps: 7 });
});

describe('workouts logged before the import', () => {
  const squats = Array.from({ length: 6 }, (_, i) => set(10 + i, 9, `2026-01-${String(10 + 3 * i).padStart(2, '0')}`, 200, 5));
  const logged = async (date: string, exerciseId: string) => {
    const workoutId = await test.store.put('workouts', { gym_id: gym, date, started_at: at(`${date} 18:00`), ended_at: at(`${date} 19:00`) });
    await test.store.logSet({ workoutId, exerciseId, machineId: null, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null });
  };
  const importSquats = () => importFitnotes(
    test.db, { exercises: [{ id: 9, name: 'Squat', measure: 'reps', sets: 6 }], sets: squats, bodyWeights: [] }, new Map([[9, 'squat']]), ZONE);
  const quads = async () => (await offeredAt(gym)).find((id) => id === 'squat' || id === 'lunge');
  beforeEach(async () => {
    for (const id of ['squat', 'lunge']) await test.store.put('exercises', { id, name: id, kind: 'dumbbell', everywhere: 1, primary_muscles: '["quadriceps"]' });
    for (const day of ['2026-02-28', '2026-03-01', '2026-03-02', '2026-03-03']) await logged(day, 'bench');
    await logged('2026-03-04', 'lunge');
  });

  it('did not pass over what the import brought', async () => {
    await importSquats();
    expect(await quads()).toBe('squat');
    await importSquats();
    expect(await quads()).toBe('squat');
    await removeFitnotes(test.db);
    expect((await test.store.daysBeforeImport()).size).toBe(0);
    await importSquats();
    expect(await quads()).toBe('squat');
  });

  it('did pass over what was already done', async () => {
    await logged('2026-02-01', 'squat');
    await importSquats();
    expect((await test.store.daysBeforeImport()).size).toBe(0);
    expect(await quads()).toBe('lunge');
  });

  it('is no reason for later ones not to pass it over', async () => {
    await importSquats();
    for (const day of ['2026-02-20', '2026-02-22', '2026-02-24', '2026-02-26']) await logged(day, 'lunge');
    expect(await quads()).toBe('lunge');
  });
});
