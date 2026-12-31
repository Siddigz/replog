import { beforeEach, describe, expect, it } from 'vitest';
import type { Muscle } from '../core/types';
import { removeFitnotes } from '../data/fitnotes';
import type { FitnotesData } from '../data/fitnotes';
import { exportCsv } from '../data/transfer';
import { saveExerciseSettings } from './exerciseSettings';
import { answerRight, answersFrom, blockedBy, notKeptOf, foundText, hasAnswers, importReviewed, nothingYet, partsOf, readAnswers, readLibrary, removalText, resultText, resultTitle, reviewOf, saveAnswers, searchLibrary } from './review';
import type { Answers, LibraryExercise, Reviewed, ReviewResult } from './review';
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
const NOTHING: ReviewResult = { workouts: 0, sets: 0, bodyWeights: 0, leftOut: [], there: 0, onDeletedDay: 0, differing: 0 };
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

  it('goes by the number of sets in each part, then by name, and stays when some are answered', () => {
    const counts = { 'Wiggle': 3, 'Machine Seated': 1, 'Abacus': 1, 'Push Ups': 4, 'Leg Press': 12, 'Barbell Curl': 4, 'Good Morning': 4, 'Lateral Dumbbell Raise': 4, 'Crunch': 1 };
    const file: FitnotesData = {
      exercises: Object.entries(counts).map(([name, sets], i) => ({ id: i + 1, name, measure: 'reps', sets })),
      sets: Object.keys(counts).map((_, i) => set(i + 1, i + 1)), bodyWeights: [],
    };
    const names = (answers: Answers) => partsOf(reviewOf(file, library, answers, TODAY)).map(({ rows }) => rows.map(({ name }) => name));
    // Equal numbers go by the name on top, such as Dumbbell Lateral Raise.
    const order = [['Wiggle', 'Abacus', 'Machine Seated'], ['Leg Press', 'Barbell Curl', 'Lateral Dumbbell Raise', 'Good Morning', 'Push Ups', 'Crunch']];
    expect(names(nothingYet)).toEqual(order);
    let answers = nothingYet;
    for (const row of reviewOf(file, library, nothingYet, TODAY)) {
      answers = answersFrom(answers, row, { becomes: { to: 'library', exerciseId: 'Pushups' }, home: true });
      expect(names(answers)).toEqual(order);
    }
  });

  it('says how many sets, when the last was, and what each becomes', () => {
    expect(one(PRESS)).toMatchObject({ title: 'Leg Press', detail: '2 sets, last on Mar 2', text: 'Machine, gym', pictured: { exerciseId: 'Leg_Press' } });
    // RepLog's name is on top, and the one of the file under it when it is another.
    expect(one(PUSH)).toMatchObject({ title: 'Push-Up', detail: 'Push Ups in your file, 1 set, last on Mar 2', text: 'Home' });
    expect(one(WIGGLE)).toMatchObject({ title: 'Wiggle', detail: '1 set, last on Mar 2', text: 'Not found in RepLog', pictured: null });
    expect(one(FOREARM)).toMatchObject({ title: 'Forearm Pull-ups', detail: '1 set, last on Mar 2', text: 'Left out', pictured: null });
    expect(one(SEATED).title).toMatch(/^Maybe /);
    expect(one(SEATED).detail).toBe('Machine Seated in your file, 1 set, last on Mar 2');
    expect(one(SEATED, become(SEATED, one(SEATED).becomes)).title).not.toMatch(/^Maybe /);
  });

  it('says that the weights of an assisted one are help, and always lets it be checked', () => {
    const file: FitnotesData = {
      exercises: ['Assisted Pull Up', 'Assisted Chin Ups', 'Pull Up'].map((name, i) => ({ id: i + 1, name, measure: 'reps', sets: 1 })),
      sets: [set(1, 1), { ...set(2, 2), weightLb: 0 }, set(3, 3)], bodyWeights: [],
    };
    const rows = (answers = nothingYet, of = library) => reviewOf(file, of, answers, TODAY);
    expect(rows().map(({ help, isOpen }) => [help, isOpen])).toEqual([['Its weights are imported as help, not as added weight', true], [null, true], [null, false]]);
    // Also when the name is the same in RepLog, or after another answer.
    expect(rows(nothingYet, [...library, { id: 'x', name: 'Assisted Pull Up', kind: 'machine', measure: 'reps', common: 1 }])[0]).toMatchObject({ isOpen: true, help: null });
    expect(rows(answersFrom(nothingYet, rows()[0], { becomes: { to: 'skip' } }))[0].help).toBeNull();
  });

  it('does not say machine twice', () => {
    expect(one(WIGGLE, become(WIGGLE, { to: 'library', exerciseId: 'Machine_Hip_Thrust' }))).toMatchObject({ title: 'Hip Thrust Machine', text: 'Gym' });
  });

  it('says cable for a cable, and the kind and the name of an own one', () => {
    expect(one(WIGGLE, become(WIGGLE, { to: 'library', exerciseId: 'Face_Pull' }))).toMatchObject({ title: 'Face Pull', text: 'Cable, gym' });
    const own = become(WIGGLE, { to: 'own', name: 'Wobble', kind: 'machine', muscles: ['chest'] });
    expect(one(WIGGLE, own)).toMatchObject({ title: 'Wobble', detail: 'Wiggle in your file, 1 set, last on Mar 2', text: 'Your own, machine, gym', pictured: { kind: 'machine' } });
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

describe('a set that RepLog has no place for', () => {
  const withLost = (notKept: { sets: number; distances: number }): FitnotesData => (
    { ...data, exercises: data.exercises.map((exercise) => (exercise.id === PRESS ? { ...exercise, notKept } : exercise)) });
  const row = (notKept: { sets: number; distances: number }) => reviewOf(withLost(notKept), library, nothingYet, TODAY)[0];

  it('makes its exercise one to check, and is told there', () => {
    expect(one(PRESS)).toMatchObject({ isUnsure: false, notKept: null });
    expect(row({ sets: 1, distances: 0 })).toMatchObject({ isOpen: true, notKept: '1 set without reps is not kept' });
    expect(row({ sets: 2, distances: 0 }).notKept).toBe('2 sets without reps are not kept');
    expect(row({ sets: 0, distances: 1 }).notKept).toBe('The distance of 1 set is not kept');
    const hang = { id: 9, name: 'Hang', measure: 'time' as const, sets: 1, notKept: { sets: 1, distances: 0 } };
    expect(reviewOf({ ...data, exercises: [hang], sets: [set(1, 9)] }, library, nothingYet, TODAY)[0].notKept)
      .toBe('1 set without a time is not kept');
    expect(notKeptOf(data)).toBeNull();
    expect(notKeptOf({ ...data, from: 'hevy' })).toBe('Notes, effort, supersets and times of day are not kept.');
    expect(notKeptOf({ ...data, from: 'hevy', notRead: ['tempo'] })).toMatch(/ RepLog does not know these columns and leaves them out: tempo\.$/);
    expect(row({ sets: 1, distances: 2 }).notKept).toBe('1 set without reps is not kept, nor the distance of 2 sets');
  });
});

describe('the word home', () => {
  it('is only there when the exercise goes on the list of Home', () => {
    const shared = become(WIGGLE, { to: 'library', exerciseId: 'Pushups' });
    expect(one(PUSH, shared).text).toBe('Gym');
    expect(one(PUSH, answersFrom(shared, one(WIGGLE, shared), { home: true })).text).toBe('Home');
  });

  it('is there when what is done at a gym has no set to keep', () => {
    const shared = become(WIGGLE, { to: 'library', exerciseId: 'Pushups' });
    const lost = { ...data, exercises: data.exercises.map((exercise) => (exercise.id === WIGGLE ? { ...exercise, notKept: { sets: 1, distances: 0 } } : exercise)) };
    expect(reviewOf(lost, library, shared, TODAY).find(({ id }) => id === PUSH)!.text).toBe('Home');
  });
});

describe('what the owner reads after', () => {
  it('adds up to the sets in the file', () => {
    const result = { ...NOTHING, workouts: 40, sets: 380, leftOut: [{ name: 'A', sets: 7 }, { name: 'B', sets: 3 }], there: 6 };
    expect(resultText(result)).toBe('396 sets in the file: 380 added, 10 left out, 6 already here.');
    expect(resultTitle(result)).toBe('Imported');
    expect(resultText({ ...result, onDeletedDay: 1, differing: 1 })).toBe(
      '398 sets in the file: 380 added, 10 left out, 6 already here, 1 on a day you deleted, 1 differs from the file, kept as it is here.');
    expect(resultText({ ...NOTHING, there: 1200, differing: 2 })).toBe('1,202 sets in the file: 1,200 already here, 2 differ from the file, kept as they are here.');
    expect(resultText({ ...NOTHING, sets: 1, bodyWeights: 2 })).toBe('1 set in the file: 1 added. 2 body weights added.');
    expect(resultText({ ...NOTHING, bodyWeights: 1 })).toBe('1 body weight added.');
  });

  it('never says that all was imported before when it was left out', () => {
    const leftOut = { ...NOTHING, leftOut: [{ name: 'A', sets: 3 }] };
    expect([resultTitle(leftOut), resultText(leftOut)]).toEqual(['Nothing imported', '3 sets in the file: 3 left out.']);
    expect([resultTitle(NOTHING), resultText(NOTHING)]).toEqual(['Nothing new', 'There is nothing new in this file.']);
    expect(resultTitle({ ...NOTHING, there: 3 })).toBe('Nothing new');
    expect(resultTitle({ ...NOTHING, bodyWeights: 3 })).toBe('Imported');
  });

  it('says what there is, and what removing it takes', () => {
    const found = { workouts: 1, sets: 6000, bodyWeights: 0, changed: 0, losesChanges: false, isSent: false };
    expect(foundText(found)).toBe('1 workout, 6,000 sets');
    expect(removalText(found)).toBe('This removes all 6,000 sets that were imported. What you logged in RepLog stays.');
    expect(removalText({ ...found, bodyWeights: 2, changed: 5 }))
      .toBe('This removes all 6,000 sets and 2 body weights that were imported, including sets you changed since. What you logged in RepLog stays.');
    expect(removalText({ ...found, changed: 1, losesChanges: true })).toBe('This removes all 6,000 sets that were imported, including sets you changed since. '
      + 'Names, notes and gyms you gave its exercises and machines go too, unless you logged sets on them. What you logged in RepLog stays.');
    expect(removalText({ ...found, sets: 0, bodyWeights: 1 })).toBe('This removes 1 body weight that was imported. What you logged in RepLog stays.');
  });
});

describe('what blocks the import', () => {
  it('an unsure match blocks the import until answered', async () => {
    const almost = { ...become(WIGGLE, { to: 'skip' }), othersRight: true };
    expect(blockedBy(review(almost), almost, data)).toBe('1 still to check');
    await expect(importReviewed(test.db, data, library, almost, 'UTC')).rejects.toThrow('1 still to check');
    expect(await test.store.list('sets')).toEqual([]);

    const done = answerRight(almost, one(SEATED, almost));
    expect(blockedBy(review(done), done, data)).toBeNull();
    expect((await importReviewed(test.db, data, library, done, 'UTC')).sets).toBe(4);
  });

  it('so does one without a match, and the others until they were looked at', () => {
    expect(blockedBy(review(), nothingYet, data)).toBe('2 still to check');
    expect(blockedBy(review({ ...allAnswered(), othersRight: false }), { ...allAnswered(), othersRight: false }, data)).toBe('Look through the others and tap “Looks right”');
    expect(blockedBy(review(allAnswered()), allAnswered(), data)).toBeNull();
  });

  it('so does a file that does not say what its weights are in, until it is chosen', async () => {
    const strong: FitnotesData = { ...data, from: 'strong', asksUnit: true };
    // Only of FitNotes is it known that this one is to be left out.
    const answers = { ...allAnswered(), becomes: { ...allAnswered().becomes, ...become(FOREARM, { to: 'skip' }).becomes }, othersRight: true };
    expect(blockedBy(reviewOf(strong, library, answers, TODAY), answers, strong)).toBe('Choose lb or kg at the top');
    await expect(importReviewed(test.db, strong, library, answers, 'UTC')).rejects.toThrow('Choose lb or kg');
    const chosen = { ...answers, unit: 'kg' as const };
    expect(blockedBy(reviewOf(strong, library, chosen, TODAY), chosen, strong)).toBeNull();
    await importReviewed(test.db, strong, library, chosen, 'UTC');
    expect(await test.db.all('SELECT DISTINCT unit FROM sets')).toEqual([{ unit: 'kg' }]);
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
    expect(result).toEqual({ ...NOTHING, workouts: 2, sets: 5, bodyWeights: 1, leftOut: [{ name: 'Forearm Pull-ups', sets: 1 }] });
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
    expect(await importReviewed(test.db, data, library, allAnswered(), 'UTC'))
      .toEqual({ ...NOTHING, there: 4, leftOut: [{ name: 'Wiggle', sets: 1 }, { name: 'Forearm Pull-ups', sets: 1 }] });
  });

  it('after an empty weight was entered, it can be removed and imported as another exercise', async () => {
    const { db, store } = test;
    const before = await store.list('machines');
    await importReviewed(db, data, library, allAnswered(), 'UTC');
    const of = { exerciseId: 'Leg_Press', machineId: 'fn-m-1', gymId: null };
    await saveExerciseSettings(store, of, { emptyWeight: 50, earlierIncluded: false });
    expect(await store.get('sets', 'fn-set-1')).toMatchObject({ weight: 70 });
    await removeFitnotes(db);
    expect([await store.list('sets'), await store.list('machines')]).toEqual([[], before]);

    const other = become(PRESS, { to: 'library', exerciseId: 'Leg_Extensions' }, allAnswered());
    expect((await importReviewed(db, data, library, other, 'UTC')).sets).toBe(4);
    expect(await store.get('sets', 'fn-set-1')).toMatchObject({ weight: 20, exercise_id: 'Leg_Extensions', updated_at: 0 });
  });
});

describe('the answers', () => {
  it('are known to be there before the file is chosen again', async () => {
    expect(await hasAnswers(test.db)).toBe(false);
    await saveAnswers(test.db, data, allAnswered());
    expect(await hasAnswers(test.db)).toBe(true);
  });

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

  it('stay as they are when a newer version of the app guesses better', async () => {
    const names = ['Seated Dumbbell Press', 'Lying Triceps Extension', 'Leg Press', 'Barbell Front Squat'];
    const file: FitnotesData = {
      exercises: names.map((name, i) => ({ id: i + 1, name, measure: 'reps', sets: 1 })), sets: names.map((_, i) => set(i + 1, i + 1)), bodyWeights: [],
    };
    // As version 1 saved them, when it guessed the first two so and the owner said yes. The last one was not answered.
    await test.db.run('INSERT INTO local (key, value) VALUES (?, ?)', ['fitnotes', JSON.stringify({
      becomes: { '1|Seated Dumbbell Press|reps': { to: 'library', exerciseId: 'Dumbbell_Bench_Press' }, '2|Lying Triceps Extension|reps': { to: 'library', exerciseId: 'Machine_Triceps_Extension' } },
      home: { '1|Seated Dumbbell Press|reps': true }, othersRight: true, seen: names.map((name, i) => `${i + 1}|${name}|reps`),
    })]);
    const answers = await readAnswers(test.db, file);
    expect(answers.othersRight).toBe(true);
    expect(reviewOf(file, library, answers, TODAY).map(({ becomes, home, isOpen }) => [becomes?.to === 'library' && becomes.exerciseId, home, isOpen])).toEqual([
      ['Dumbbell_Bench_Press', true, false], ['Machine_Triceps_Extension', false, false], ['Leg_Press', false, false], ['Front_Barbell_Squat', false, true],
    ]);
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
