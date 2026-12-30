import { beforeEach, describe, expect, it } from 'vitest';
import type { Muscle } from '../core/types';
import { removeFitnotes } from '../data/fitnotes';
import type { FitnotesData } from '../data/fitnotes';
import { exportCsv } from '../data/transfer';
import { answerRight, answersFrom, blockedBy, importReviewed, nothingYet, partsOf, readAnswers, readLibrary, reviewOf, saveAnswers, searchLibrary } from './review';
import type { Answers, LibraryExercise, Reviewed } from './review';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { readWorkout } from './workout';

const TODAY = '2026-05-01';
let test: TestStore;
let library: LibraryExercise[];

const set = (id: number, exerciseId: number, date = '2026-03-02') => ({ id, exerciseId, date, weightLb: 20, reps: 10, seconds: null });
const NAMES = ['Leg Press', 'Machine Seated', 'Wiggle', 'Forearm Pull-ups', 'Push Ups'];
const data: FitnotesData = {
  exercises: NAMES.map((name, i) => ({ id: i + 1, name, measure: 'reps', sets: i === 0 ? 2 : 1, ...(name === 'Push Ups' && { home: true as const }) })),
  sets: [set(1, 1), set(2, 1, '2025-11-06'), set(3, 2), set(4, 3), set(5, 4), set(6, 5)],
  bodyWeights: [{ id: 1, date: '2026-03-02', time: '07:15:00', value: 150.5, unit: 'lb' }],
};
const [PRESS, SEATED, WIGGLE, FOREARM, PUSH] = [1, 2, 3, 4, 5];

beforeEach(async () => {
  test = await openTestStore(1000);
  await test.store.seedLibrary();
  library = await readLibrary(test.store);
});

const review = (answers: Answers = nothingYet) => reviewOf(data, library, answers, TODAY);
const one = (id: number, answers?: Answers) => review(answers).find((row) => row.id === id)!;
const become = (id: number, becomes: Reviewed['becomes'], answers: Answers = nothingYet) => answersFrom(answers, one(id, answers), { becomes });
const allAnswered = (): Answers => {
  let answers = become(SEATED, { to: 'library', exerciseId: 'Machine_Seated_Row' });
  answers = become(WIGGLE, { to: 'skip' }, answers);
  return { ...answers, othersRight: true };
};

describe('the list', () => {
  it('has every exercise of the file, those to check first', () => {
    const parts = partsOf(review());
    expect(parts.map(({ heading, rows }) => [heading, rows.map(({ name }) => name)])).toEqual([
      ['Please check', ['Machine Seated', 'Wiggle']], ['These look right', ['Leg Press', 'Push Ups']], ['Left out', ['Forearm Pull-ups']],
    ]);
  });

  it('says how many sets, when the last was, and what each becomes', () => {
    expect(one(PRESS)).toMatchObject({ detail: '2 sets, last on Mar 2', text: 'Leg Press, machine, gym', pictured: { exerciseId: 'Leg_Press' } });
    expect(one(PUSH)).toMatchObject({ detail: '1 set, last on Mar 2', text: 'Push-Up, home' });
    expect(one(WIGGLE)).toMatchObject({ text: 'Not found in RepLog', pictured: null });
    expect(one(FOREARM)).toMatchObject({ text: 'Left out', pictured: null });
    expect(one(SEATED).text).toMatch(/^Maybe /);
  });

  it('does not say machine twice', () => {
    expect(one(WIGGLE, become(WIGGLE, { to: 'library', exerciseId: 'Machine_Hip_Thrust' })).text).toBe('Hip Thrust Machine, gym');
  });

  it('says cable for a cable, and the kind and the name of an own one', () => {
    expect(one(WIGGLE, become(WIGGLE, { to: 'library', exerciseId: 'Face_Pull' })).text).toBe('Face Pull, cable, gym');
    const own = become(WIGGLE, { to: 'own', name: 'Wiggle', kind: 'machine', muscles: ['chest'] });
    expect(one(WIGGLE, own)).toMatchObject({ text: 'Your own, machine, gym', pictured: { kind: 'machine' } });
  });

  it('keeps an answered one in its place, and moves one that is now left out to the end', () => {
    const answers = become(PRESS, { to: 'skip' }, become(WIGGLE, { to: 'skip' }));
    expect(partsOf(review(answers)).map(({ rows }) => rows.map(({ id }) => id))).toEqual([[SEATED, WIGGLE], [PUSH], [PRESS, FOREARM]]);
  });

  it('names what else becomes the same, unless each has its own machine', () => {
    const shared = become(WIGGLE, { to: 'library', exerciseId: 'Pushups' });
    expect(one(WIGGLE, shared).sameAs).toEqual(['Push Ups']);
    expect(one(PUSH, shared).sameAs).toEqual(['Wiggle']);
    expect(one(WIGGLE, become(WIGGLE, { to: 'library', exerciseId: 'Leg_Press' })).sameAs).toEqual([]);
  });
});

describe('what blocks the import', () => {
  it('an unsure match blocks the import until answered', async () => {
    const almost = { ...become(WIGGLE, { to: 'skip' }), othersRight: true };
    expect(blockedBy(review(almost), almost)).toBe('1 still to check');
    await expect(importReviewed(test.db, data, library, almost, 'UTC')).rejects.toThrow('1 still to check');
    expect(await test.store.list('sets')).toEqual([]);

    const done = answerRight(almost, one(SEATED, almost));
    expect(blockedBy(review(done), done)).toBeNull();
    expect((await importReviewed(test.db, data, library, done, 'UTC')).sets).toBe(4);
  });

  it('so does one without a match, and the others until they were looked at', () => {
    expect(blockedBy(review(), nothingYet)).toBe('2 still to check');
    expect(blockedBy(review({ ...allAnswered(), othersRight: false }), { ...allAnswered(), othersRight: false })).toBe('Look through the others and tap “Looks right”');
    expect(blockedBy(review(allAnswered()), allAnswered())).toBeNull();
  });

  it('choosing gym or home is no answer to what it is', () => {
    const answers = answersFrom(nothingYet, one(SEATED), { home: true });
    expect(one(SEATED, answers)).toMatchObject({ home: true, isOpen: true });
  });

  it('nor is an exercise that was deleted since', () => {
    const answers = become(WIGGLE, { to: 'library', exerciseId: 'Gone' });
    expect(one(WIGGLE, answers)).toMatchObject({ isOpen: true, becomes: null });
  });
});

describe('importReviewed', () => {
  it('imports what the answers say and tells what was left out', async () => {
    let answers = allAnswered();
    answers = become(WIGGLE, { to: 'own', name: 'My Wiggle', kind: 'dumbbell', muscles: ['biceps'] }, answers);
    const result = await importReviewed(test.db, data, library, answers, 'UTC');
    expect(result).toEqual({ workouts: 2, sets: 5, bodyWeights: 1, leftOut: [{ name: 'Forearm Pull-ups', sets: 1 }] });
    expect(await test.store.get('exercises', 'fn-ex-3')).toMatchObject({ name: 'My Wiggle', kind: 'dumbbell', primary_muscles: '["biceps"]' });
    expect([...(await test.store.listAt('home')).added]).toEqual(['Pushups']);
  });

  it('keeps an exercise of Home away from the gyms, also when it was imported a second time', async () => {
    const { db, store } = await openTestStore(1000);
    await store.put('exercises', { id: 'Pushups', name: 'Push-Up', kind: 'bodyweight', everywhere: 1, primary_muscles: '["chest"]' });
    await store.put('gyms', { id: 'gymA', name: 'Gym A' });
    const pushUps: FitnotesData = { exercises: [data.exercises[4]], sets: [set(6, PUSH)], bodyWeights: [] };
    const now = at('2026-03-05 18:00');
    const bring = async () => importReviewed(db, pushUps, await readLibrary(store), { ...nothingYet, othersRight: true }, 'UTC');
    const suggested = async (gymId: string) => {
      const workoutId = await store.put('workouts', { gym_id: gymId, date: '2026-03-05', started_at: now });
      const { next } = (await readWorkout(store, workoutId, now, ZONE))!;
      await store.remove('workouts', workoutId);
      return next.map(({ exerciseId }) => exerciseId);
    };
    const link = async () => (await db.all('SELECT updated_at, deleted, available FROM exercise_gyms WHERE id = ?', ['eg|Pushups|home']))[0];

    expect(await suggested('gymA')).toContain('Pushups');
    await bring();
    expect(await link()).toEqual({ updated_at: 0, deleted: 0, available: 1 });
    expect(await suggested('gymA')).not.toContain('Pushups');
    expect(await suggested('home')).toContain('Pushups');
    await removeFitnotes(db);
    expect(await suggested('gymA')).toContain('Pushups');
    await bring();
    expect(await link()).toMatchObject({ deleted: 0, available: 1 });
    expect(await suggested('gymA')).not.toContain('Pushups');
  });

  it('makes up no gym and no time in the file for a spreadsheet', async () => {
    await importReviewed(test.db, data, library, allAnswered(), 'UTC');
    const [heading, ...lines] = (await exportCsv(test.db)).trim().split('\r\n');
    expect(heading).toBe('date,gym,exercise,machine,set,weight,unit,reps,seconds');
    expect(lines).toContain('2026-03-02,,Push-Up,,1,20,lb,10,');
    for (const line of lines) expect(line).toMatch(/^\d{4}-\d\d-\d\d,,/);
  });

  it('the same file twice adds nothing', async () => {
    await importReviewed(test.db, data, library, allAnswered(), 'UTC');
    expect(await importReviewed(test.db, data, library, allAnswered(), 'UTC')).toMatchObject({ workouts: 0, sets: 0, bodyWeights: 0 });
  });
});

describe('the answers', () => {
  it('are there again after the app was closed, for this file only', async () => {
    await saveAnswers(test.db, data, allAnswered());
    expect(await readAnswers(test.db, data)).toEqual(allAnswered());
    const other = { ...data, exercises: data.exercises.map((exercise) => ({ ...exercise, name: `${exercise.name} 2` })) };
    expect(await readAnswers(test.db, other)).toEqual(nothingYet);
  });

  it('stay for the exercises that a newer backup still has, whose others have to be looked at again', async () => {
    await saveAnswers(test.db, data, allAnswered());
    const newer = { ...data, exercises: [...data.exercises, { id: 9, name: 'Crunch', measure: 'reps' as const, sets: 1 }], sets: [...data.sets, set(9, 9)] };
    const answers = await readAnswers(test.db, newer);
    expect(answers.othersRight).toBe(false);
    expect(reviewOf(newer, library, answers, TODAY).filter(({ isOpen }) => isOpen)).toEqual([]);
  });

  it('start again when they cannot be read', async () => {
    await test.db.run("INSERT INTO local (key, value) VALUES ('fitnotes', 'nonsense')");
    expect(await readAnswers(test.db, data)).toEqual(nothingYet);
  });
});

describe('searchLibrary', () => {
  const names = (text: string, name = 'Rope Row', measure: 'reps' | 'time' = 'reps') => searchLibrary(library, { name, measure }, text).map((found) => found.name);

  it('finds by a part of the name, as Find does', () => {
    expect(names('pullup')).toEqual(expect.arrayContaining(['Pull-Up', 'Neutral-Grip Pull-Up']));
  });

  it('lists only what is measured the same way', () => {
    expect(names('plank')).toEqual([]);
    expect(names('plank', 'Hold', 'time')).toEqual(['Plank', 'Side Plank']);
  });

  it('starts with the names that are most like it', () => {
    expect(names('', 'Leg Extensions')[0]).toBe('Leg Extension');
  });

  it('finds an exercise that the owner added', async () => {
    const muscles: Muscle[] = ['chest'];
    await test.store.put('exercises', { id: 'mine', name: 'Zed Press', kind: 'other', custom: 1, primary_muscles: JSON.stringify(muscles) });
    library = await readLibrary(test.store);
    expect(names('zed')).toEqual(['Zed Press']);
  });
});
