// Importing the exercises of a file one at a time, taking one back, and starting over. Made-up data.
import { beforeEach, describe, expect, it } from 'vitest';
import { WEIGHTS, importFitnotes, readHere, readImported, removeFitnotes } from '../data/fitnotes';
import type { FitnotesData } from '../data/fitnotes';
import { TABLES } from '../data/schema';
import { watchDb } from '../data/watchDb';
import { readProgress } from '../data/importProgress';
import { saveExerciseSettings } from './exerciseSettings';
import {
  answersFrom, blockedBy, goOnText, hasAnswers, importOne, importReviewed, importedText, isLeft, listOf, nothingYet, partsOf, progressOf, progressText,
  readAnswers, readLibrary, saveAnswers, saveProgress, startOver, startOverText, takeBack, withUnit, withoutAnswer,
} from './review';
import type { Answers, Becomes, Reviewed } from './review';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';

const NOW = at('2026-04-01 18:00');
const TODAY = '2026-04-01';
const PRESS = 'Leg_Press';
const DUMBBELL = 'Dumbbell_Bench_Press';
const [BLUE, BENCH, ODD, RED, HOME_PUSH, GYM_PUSH, ROW, FLAT, LOST] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const KEPT = [BLUE, BENCH, ODD, RED, HOME_PUSH, GYM_PUSH, ROW, FLAT];
const NAMES = ['Blue Press', 'Bench', 'Odd Thing', 'Red Press', 'Push Ups', 'Gym Push', 'Machine Seated', 'Flat One', 'Lost'];

// Every exercise on three days, mixed within each.
const sets = ['2026-03-02', '2026-03-04', '2026-03-09'].flatMap((date, day) => [0, 1].flatMap((round) => NAMES.map((_, i) => ({
  id: day * 100 + round * 10 + ((i * 4 + day) % 9) + 1, exerciseId: i + 1, date, weightLb: i === 4 || i === 5 ? 0 : 40 + i,
  reps: i + 1 === LOST ? null : 10, seconds: null,
}))));
const data: FitnotesData = {
  exercises: NAMES.map((name, i) => ({
    id: i + 1, name, measure: 'reps', sets: 6, ...(i + 1 === HOME_PUSH && { home: true as const }), ...(i + 1 === LOST && { notKept: { sets: 6, distances: 0 } }),
  })),
  sets, bodyWeights: [{ id: 1, date: '2026-03-02', time: '07:15:00', value: 150, unit: 'lb' }, { id: 2, date: '2026-03-20', time: '07:15:00', value: 151, unit: 'lb' }],
};
const BECOMES: Record<number, Becomes> = {
  [BLUE]: { to: 'library', exerciseId: PRESS }, [BENCH]: { to: 'library', exerciseId: DUMBBELL }, [ODD]: { to: 'own', name: 'Mine', kind: 'dumbbell', muscles: ['chest'] },
  [RED]: { to: 'library', exerciseId: PRESS }, [HOME_PUSH]: { to: 'library', exerciseId: 'Pushups' }, [GYM_PUSH]: { to: 'library', exerciseId: 'Pushups' },
  [ROW]: { to: 'own', name: 'My Row', kind: 'machine', muscles: ['lats'] }, [FLAT]: { to: 'library', exerciseId: DUMBBELL },
};
const keyOf = (id: number) => `${id}|${NAMES[id - 1]}|reps`;
const answersOf = (becomes = BECOMES): Answers => ({ becomes: Object.fromEntries(Object.entries(becomes).map(([id, one]) => [keyOf(Number(id)), one])), home: {} });
const ALL: Reviewed['id'][] = [...KEPT, WEIGHTS];

let test: TestStore;
const fresh = async (): Promise<TestStore> => {
  const made = await openTestStore(NOW);
  await made.store.seedLibrary();
  await made.store.put('gyms', { id: 'gymA', name: 'Gym A' });
  // Before the import, on a day of its own.
  await made.store.put('workouts', { id: 'w', gym_id: 'gymA', date: '2026-03-30', started_at: at('2026-03-30 18:00') });
  await made.store.put('sets', { id: 'squat', workout_id: 'w', exercise_id: 'Barbell_Squat', position: 0, weight: 100, unit: 'lb', reps: 5, logged_at: at('2026-03-30 18:05') });
  return made;
};
beforeEach(async () => { test = await fresh(); });

const library = (to = test) => readLibrary(to.store);
const one = async (id: Reviewed['id'], answers = answersOf(), to = test, file = data) => importOne(to.db, file, await library(to), answers, id, ZONE);
const rest = async (answers = answersOf(), to = test, file = data) => importReviewed(to.db, file, await library(to), answers, ZONE);
const back = (id: Reviewed['id'], answers = answersOf(), to = test) => takeBack(to.db, data, answers, id);
const list = async (answers = answersOf(), file = data) => listOf(file, await library(), answers, TODAY, await readHere(test.db, file));
const log = (workoutId: string, exerciseId: string, machineId: string | null = null, weight = 77) => test.store.logSet({
  workoutId, exerciseId, machineId, weight, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
});
const enter = (exerciseId: string, machineId: string | null, emptyWeight: number, earlierIncluded = false) =>
  saveExerciseSettings(test.store, { exerciseId, machineId, gymId: 'gymA' }, { emptyWeight, earlierIncluded });
async function tables({ db } = test): Promise<Record<string, Record<string, unknown>[]>> {
  const [days] = await db.all<{ value: string }>("SELECT value FROM local WHERE key = 'before_import'");
  return {
    ...Object.fromEntries(await Promise.all(TABLES.map(async (table) => [table, await db.all<Record<string, unknown>>(`SELECT * FROM ${table} ORDER BY id`)] as const))),
    daysBefore: days ? [JSON.parse(days.value) as Record<string, unknown>] : [],
  };
}
/** The same without when a row was written. */
const values = async (to = test) => Object.fromEntries(Object.entries(await tables(to))
  .map(([table, rows]) => [table, rows.map(({ updated_at, dirty, ...row }) => row)]));
function shuffled<T>(items: T[], seed: number): T[] {
  let state = seed;
  const next = () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
  return items.map((item) => ({ item, by: next() })).sort((a, b) => a.by - b.by).map(({ item }) => item);
}
const lengths = async (exerciseId: string, machineId: string | null) =>
  (await test.store.history({ exerciseId, machineId }, 'lb')).map(({ sets: all }) => all.length);

describe('one at a time', () => {
  it('in any order gives the same rows as all at once', { timeout: 60_000 }, async () => {
    await rest();
    const once = await tables();
    expect(once.sets).toHaveLength(1 + 8 * 6);
    expect(once.workouts).toHaveLength(1 + 3);
    expect(once.daysBefore).toMatchObject([{ [PRESS]: ['2026-03-30'], 'fn-ex-3': ['2026-03-30'] }]);
    for (let seed = 1; seed <= 25; seed++) {
      const other = await fresh();
      for (const id of shuffled(ALL, seed)) await one(id, answersOf(), other);
      expect(await tables(other), `seed ${seed}`).toEqual(once);
    }
  });

  it('then the rest gives the same too', async () => {
    await rest();
    const once = await tables();
    test = await fresh();
    await one(FLAT);
    await one(HOME_PUSH);
    expect([...(await test.store.listAt('home')).imported]).toEqual(['Pushups']);
    expect(await rest()).toMatchObject({ sets: 36, there: 12, differing: 0, bodyWeights: 2, leftOut: [{ name: 'Lost', sets: 6 }] });
    // What was done at a gym too is no longer only of Home.
    expect([...(await test.store.listAt('home')).imported]).toEqual([]);
    expect(await tables()).toEqual(once);
  });

  it('brings only that one, puts a day in one workout, and says how much came', async () => {
    const found = await one(BLUE);
    expect(found).toEqual({ workouts: 3, sets: 6, bodyWeights: 0 });
    expect(importedText({ called: 'Leg Press', id: BLUE }, found)).toBe('Leg Press: 6 sets imported');
    expect(await one(BENCH)).toEqual({ workouts: 0, sets: 6, bodyWeights: 0 });
    expect(await test.db.all("SELECT DISTINCT exercise_id AS id FROM sets WHERE id GLOB 'fn-*' ORDER BY exercise_id")).toEqual([{ id: DUMBBELL }, { id: PRESS }]);
    expect(importedText({ called: 'Body weights', id: WEIGHTS }, await one(WEIGHTS))).toBe('2 body weights imported');
    expect(await one(BLUE)).toEqual({ workouts: 0, sets: 0, bodyWeights: 0 });
  });

  it('takes a guess that was not answered, and refuses one without any or left out', async () => {
    const guessed = (await list(nothingYet)).find(({ id }) => id === ROW)!;
    expect(guessed).toMatchObject({ isOpen: true, becomes: { to: 'library' } });
    expect((await one(ROW, nothingYet)).sets).toBe(6);
    const out = answersFrom(nothingYet, (await list()).find(({ id }) => id === BLUE)!, { becomes: { to: 'skip' } });
    await expect(one(BLUE, out)).rejects.toThrow('Choose an exercise');
    await expect(rest(nothingYet)).rejects.toThrow('still to check');
  });

  it('changes nothing when it fails part way', async () => {
    await one(BLUE);
    const before = await tables();
    const failing = watchDb(test.db, ({ call, sql }) => {
      if (call === 'run' && /INSERT INTO "?sets/.test(sql)) throw new Error('disk full');
    });
    await expect(importOne(failing, data, await library(), answersOf(), BENCH, ZONE)).rejects.toThrow('disk full');
    expect(await tables()).toEqual(before);
  });

  it('keeps the guesses of the others when one was added as an own one', async () => {
    const file: FitnotesData = {
      exercises: ['Zork Wobble', 'Zork Wobbles', 'Zork Wobble Twist'].map((name, i) => ({ id: i + 1, name, measure: 'reps', sets: 1 })),
      sets: [1, 2, 3].map((id) => ({ id, exerciseId: id, date: '2026-03-02', weightLb: 5, reps: 5, seconds: null })), bodyWeights: [],
    };
    const others = async () => (await list(nothingYet, file)).slice(1).map(({ becomes, isOpen }) => [becomes, isOpen]);
    const before = await others();
    await one(1, { becomes: { '1|Zork Wobble|reps': { to: 'own', name: 'Zork Wobble', kind: 'dumbbell', muscles: [] } }, home: {} }, test, file);
    expect(await others()).toEqual(before);
  });
});

describe('the weight without plates', () => {
  it('entered between two imports is the same as entered after both', async () => {
    for (const id of [BENCH, FLAT, BLUE, RED]) await one(id);
    await enter(DUMBBELL, null, 10);
    await enter(PRESS, 'fn-m-1', 75);
    const after = await values();
    for (const [first, second] of [[BENCH, FLAT], [FLAT, BENCH]]) {
      test = await fresh();
      await one(first);
      await one(BLUE);
      await enter(DUMBBELL, null, 10);
      await enter(PRESS, 'fn-m-1', 75);
      await one(second);
      // On a machine of its own, that has none.
      await one(RED);
      expect(await values()).toEqual(after);
    }
  });

  it('is not added when those that were there included it', async () => {
    await one(BENCH);
    await enter(DUMBBELL, null, 10, true);
    await one(FLAT);
    expect(await test.db.all("SELECT DISTINCT weight FROM sets WHERE id GLOB 'fn-*' ORDER BY weight")).toEqual([{ weight: 41 }, { weight: 47 }]);
  });

  it('is there again after one was taken back', async () => {
    await one(BENCH);
    await one(FLAT);
    await enter(DUMBBELL, null, 10);
    const before = await values();
    await back(BENCH);
    await one(BENCH);
    expect(await values()).toEqual(before);
  });
});

describe('taking one back', () => {
  it('in any order is as if it had never come', { timeout: 60_000 }, async () => {
    for (let seed = 1; seed <= 25; seed++) {
      test = await fresh();
      const order = shuffled(ALL, seed);
      const gone = order.slice(0, 1 + (seed % 5));
      for (const id of order) await one(id);
      for (const id of shuffled(gone, seed + 100)) await back(id);
      const never = await fresh();
      for (const id of ALL) if (!gone.includes(id)) await one(id, answersOf(), never);
      expect(await tables(), `seed ${seed}, without ${gone.join()}`).toEqual(await tables(never));
    }
  });

  it('and importing it as something else is like a first import of that', async () => {
    const other = answersOf({ ...BECOMES, [ROW]: { to: 'library', exerciseId: PRESS }, [BLUE]: { to: 'own', name: 'Blue', kind: 'cable', muscles: ['chest'] } });
    await rest();
    for (const id of [ROW, BLUE]) await back(id);
    for (const id of [BLUE, ROW]) await one(id, other);
    const first = await fresh();
    await rest(other, first);
    expect(await tables()).toEqual(await tables(first));
  });

  it('removes a day whose only sets were of it, and keeps one with others', async () => {
    const file = { ...data, exercises: data.exercises.slice(0, 2), sets: data.sets.filter(({ exerciseId, date }) => exerciseId === BLUE || (exerciseId === BENCH && date === '2026-03-04')) };
    await one(BLUE, answersOf(), test, file);
    await one(BENCH, answersOf(), test, file);
    await takeBack(test.db, file, answersOf(), BLUE);
    expect(await test.db.all("SELECT id FROM workouts WHERE id GLOB 'fn-*'")).toEqual([{ id: 'fn-w-2026-03-04' }]);
    await takeBack(test.db, file, answersOf(), BENCH);
    expect(await tables()).toEqual(await tables(await fresh()));
  });

  it('keeps a set logged by hand on such a day, with what it is on', async () => {
    await one(BLUE);
    await one(ROW);
    const own = [await log('fn-w-2026-03-02', PRESS, 'fn-m-1'), await log('fn-w-2026-03-04', 'fn-ex-7', 'fn-m-7')];
    const read = () => Promise.all(own.map((id) => test.store.get('sets', id)));
    const before = await read();
    await back(BLUE);
    await back(ROW);
    expect(await read()).toEqual(before);
    expect((await test.db.all<{ id: string }>("SELECT id FROM workouts WHERE id GLOB 'fn-*' ORDER BY id")).map(({ id }) => id)).toEqual(['fn-w-2026-03-02', 'fn-w-2026-03-04']);
    expect(await lengths(PRESS, 'fn-m-1')).toEqual([1]);
    expect(await lengths('fn-ex-7', 'fn-m-7')).toEqual([1]);
    // They come back into the same workouts, each in a place of its own.
    await one(ROW);
    await one(BLUE);
    const places = await test.db.all<{ place: string }>("SELECT workout_id || ' ' || position AS place FROM sets WHERE deleted = 0");
    expect(new Set(places.map(({ place }) => place)).size).toBe(places.length);
    expect(await read()).toEqual(before);
  });

  it('leaves the other one that became the same exercise', async () => {
    for (const id of [HOME_PUSH, GYM_PUSH, BLUE, RED]) await one(id);
    await back(GYM_PUSH);
    await back(BLUE);
    expect(await lengths('Pushups', null)).toEqual([2, 2, 2]);
    expect(await lengths(PRESS, 'fn-m-4')).toEqual([2, 2, 2]);
    expect(await test.store.get('machines', 'fn-m-1')).toBeNull();
    // Only the one done at home is left.
    expect([...(await test.store.listAt('home')).imported]).toEqual(['Pushups']);
    await back(HOME_PUSH);
    expect([...(await test.store.listAt('home')).imported]).toEqual([]);
  });

  it('leaves an own exercise that another one became, until that goes too', async () => {
    const shared = answersOf({ ...BECOMES, [BENCH]: { to: 'library', exerciseId: 'fn-ex-3' } });
    await one(ODD);
    await one(BENCH, shared);
    await back(ODD, shared);
    expect(await test.store.get('exercises', 'fn-ex-3')).toMatchObject({ name: 'Mine' });
    expect(await lengths('fn-ex-3', null)).toEqual([2, 2, 2]);
    // Answered anew, it is what that says.
    await one(ODD, answersOf({ ...BECOMES, [ODD]: { to: 'own', name: 'Other', kind: 'dumbbell', muscles: [] } }));
    expect(await test.store.get('exercises', 'fn-ex-3')).toMatchObject({ name: 'Other' });
    await back(ODD, shared);
    await back(BENCH, shared);
    expect(await tables()).toEqual(await tables(await fresh()));
  });

  it('keeps on the list of Home what was put there by hand, also when something done at a gym comes', async () => {
    await test.store.addAt('Pushups', 'home');
    const before = await test.db.all('SELECT * FROM exercise_gyms');
    for (const id of [HOME_PUSH, GYM_PUSH]) await one(id);
    for (const id of [GYM_PUSH, HOME_PUSH]) await back(id);
    expect(await test.db.all('SELECT * FROM exercise_gyms')).toEqual(before);
  });

  it('says what goes, and refuses once it can be in the online backup', async () => {
    await one(BLUE);
    await one(BENCH);
    await test.store.put('machines', { id: 'fn-m-1', name: 'Mine' });
    expect(await readImported(test.db, { data, only: BLUE })).toEqual({ workouts: 3, sets: 6, bodyWeights: 0, changed: 0, losesChanges: true, isSent: false });
    expect(await readImported(test.db, { data, only: BENCH })).toMatchObject({ sets: 6, losesChanges: false });
    expect(await readImported(test.db, { data, only: RED })).toBeNull();
    await test.db.run("INSERT INTO local (key, value) VALUES ('waiting_since', '1')");
    const before = await tables();
    await expect(back(BLUE)).rejects.toThrow('online backup');
    await expect(startOver(test.db, data)).rejects.toThrow('online backup');
    expect(await tables()).toEqual(before);
    // More can still come.
    expect((await one(RED)).sets).toBe(6);
  });

  it('lets what was only of Home be at the gyms too so that the online backup knows, once it can have it', async () => {
    await one(HOME_PUSH);
    await test.db.run("INSERT INTO local (key, value) VALUES ('waiting_since', '1')");
    await one(GYM_PUSH);
    expect(await test.db.all('SELECT updated_at, deleted, dirty FROM exercise_gyms')).toEqual([{ updated_at: 500, deleted: 0, dirty: 1 }]);
  });

  it('after its sets were deleted by hand lets it come again', async () => {
    await one(BLUE);
    for (const { id } of sets.filter(({ exerciseId }) => exerciseId === BLUE)) await test.store.remove('sets', `fn-set-${id}`);
    expect((await list()).find(({ id }) => id === BLUE)).toMatchObject({ state: 'imported' });
    await back(BLUE);
    expect((await one(BLUE)).sets).toBe(6);
  });
});

describe('the list', () => {
  const headings = async (answers = answersOf()) => partsOf(await list(answers)).map(({ heading, rows }) => [heading, rows.map(({ id }) => id)] as const);
  const said = async (answers = answersOf()) => progressText(progressOf(await list(answers)));

  it('says how much is imported, and has that last', async () => {
    expect(await said()).toBe('Nothing imported yet');
    await one(BLUE);
    await one(WEIGHTS);
    expect(await said()).toBe('2 of 10 imported');
    const parts = await headings();
    expect(parts.at(-1)).toEqual(['Imported', [BLUE, WEIGHTS]]);
    // Nothing of it can be kept.
    expect(parts.find(([heading]) => heading === 'Left out')).toEqual(['Left out', [LOST]]);
    expect((await list()).find(({ id }) => id === LOST)).toMatchObject({ state: 'nothing', isOpen: false, text: 'Nothing to import' });
    expect((await list()).filter(isLeft)).toHaveLength(7);
    await rest();
    expect(await said()).toBe('9 of 10 imported');
    expect((await list()).filter(isLeft)).toEqual([]);
    await back(ROW);
    expect(await said()).toBe('8 of 10 imported');
    // Without its answer it has to be checked again.
    expect((await headings(withoutAnswer(answersOf(), { key: keyOf(ROW) })))[0]).toEqual(['Please check', [ROW]]);
  });

  it('goes by the rows for what an imported one is, not by the answers', async () => {
    await one(ROW);
    await one(BLUE);
    const rows = await list(nothingYet);
    expect(rows.find(({ id }) => id === ROW)).toMatchObject({ title: 'My Row', state: 'imported', isUnsure: false, becomes: { to: 'library', exerciseId: 'fn-ex-7' } });
    expect(rows.find(({ id }) => id === BLUE)).toMatchObject({ title: 'Leg Press', state: 'imported' });
  });

  it('tells what a newer file has more, which goes to the same exercise', async () => {
    await rest();
    const newer = { ...data, sets: [...data.sets, { ...data.sets[0], id: 900, date: '2026-03-25', exerciseId: BLUE }] };
    const rows = await list(nothingYet, newer);
    expect(rows.find(({ id }) => id === BLUE)).toMatchObject({
      state: 'some', isOpen: false, becomes: { exerciseId: PRESS }, detail: expect.stringContaining('1 of them new') });
    expect(progressText(progressOf(rows))).toBe('8 of 10 imported, 1 with something new');
    expect((await one(BLUE, nothingYet, test, newer)).sets).toBe(1);
    expect(progressText(progressOf(await list(nothingYet, newer)))).toBe('9 of 10 imported');
  });

  it('asks again when the exercise of an earlier import was deleted and a newer file has more', async () => {
    await one(ROW);
    await one(BENCH);
    for (const id of ['fn-ex-7', DUMBBELL]) await test.store.remove('exercises', id);
    expect((await list()).find(({ id }) => id === ROW)).toMatchObject({ state: 'imported', becomes: null, isOpen: false, text: 'Its exercise was deleted in RepLog' });
    const newer = { ...data, sets: [...data.sets, { ...data.sets[0], id: 900, date: '2026-03-25', exerciseId: BENCH }] };
    const row = async (answers: Answers) => (await list(answers, newer)).find(({ id }) => id === BENCH)!;
    expect(await row(nothingYet)).toMatchObject({ state: 'some', isOpen: true });
    const other = answersFrom(nothingYet, await row(nothingYet), { becomes: { to: 'library', exerciseId: PRESS } });
    expect(await row(other)).toMatchObject({ isOpen: false, becomes: { exerciseId: PRESS } });
    expect((await one(BENCH, other, test, newer)).sets).toBe(1);
  });

  it('keeps the unit that the first import was in', async () => {
    const strong: FitnotesData = { ...data, from: 'strong', asksUnit: true, bodyWeights: [] };
    await expect(one(BLUE, answersOf(), test, strong)).rejects.toThrow('Choose lb or kg');
    await one(BLUE, { ...answersOf(), unit: 'kg' }, test, strong);
    expect(withUnit(answersOf(), strong, await readHere(test.db, strong)).unit).toBe('kg');
    await one(BENCH, { ...answersOf(), unit: 'lb' }, test, strong);
    expect(await test.db.all("SELECT DISTINCT unit FROM sets WHERE id GLOB 'fn-*'")).toEqual([{ unit: 'kg' }]);
    // The same numbers in a file of another app are not here.
    expect(progressOf(await list())).toMatchObject({ imported: 0 });
  });
});

describe('starting over', () => {
  it('forgets the answers and all that was imported, as on the first day', async () => {
    await saveAnswers(test.db, data, answersOf());
    expect(startOverText(await readImported(test.db, { data }))).toBe('This forgets your answers. Nothing is imported yet, so nothing else changes.');
    await one(BLUE);
    await one(WEIGHTS);
    await saveProgress(test.db, data, await library(), answersOf());
    const own = await log('w', PRESS, 'fn-m-1');
    expect(startOverText(await readImported(test.db, { data })))
      .toBe('This forgets your answers. This removes all 6 sets and 2 body weights that were imported. What you logged in RepLog stays.');
    await startOver(test.db, data);
    expect(await hasAnswers(test.db)).toBe(false);
    expect(await readAnswers(test.db, data)).toEqual(nothingYet);
    expect(await readProgress(test.db)).toBeNull();
    expect(await readImported(test.db)).toBeNull();
    expect(await test.store.get('sets', own)).toMatchObject({ weight: 77 });
    expect(progressText(progressOf(await list(nothingYet)))).toBe('Nothing imported yet');
  });

  it('leaves what came from another app', async () => {
    const strong: FitnotesData = { ...data, from: 'strong', bodyWeights: [] };
    await one(BLUE, answersOf(), test, strong);
    await one(ROW, answersOf(), test, strong);
    const before = await tables();
    await saveAnswers(test.db, strong, answersOf());
    await one(ROW);
    await one(ODD);
    await startOver(test.db, data);
    expect(await tables()).toEqual(before);
    expect(await hasAnswers(test.db)).toBe(true);
    await startOver(test.db, strong);
    expect(await tables()).toEqual(await tables(await fresh()));
  });
});

const says = async () => goOnText(test.db, await readImported(test.db) !== null);

describe('what Settings says', () => {
  it('is how far it is, from the rows', async () => {
    expect(await says()).toBeNull();
    // A file that was only looked at.
    await saveProgress(test.db, data, await library(), nothingYet);
    expect(await says()).toBeNull();
    await saveProgress(test.db, data, await library(), answersOf());
    expect(await says()).toBe('Nothing imported yet. Choose the same file again to go on.');
    await one(BLUE);
    await one(ROW);
    expect(await says()).toBe('2 of 10 imported. Choose the same file again to go on.');
    await back(BLUE);
    expect(await says()).toBe('1 of 10 imported. Choose the same file again to go on.');
    await rest();
    expect(await says()).toBeNull();
    // Removed in Settings, where the file is not known.
    await removeFitnotes(test.db);
    expect(await says()).toBe('Nothing imported yet. Choose the same file again to go on.');
  });

  it('writes nothing when nothing changed, so that the screens do not read for ever', async () => {
    await saveProgress(test.db, data, await library(), answersOf());
    const calls: string[] = [];
    await saveProgress(watchDb(test.db, ({ call }) => { calls.push(call); }), data, await library(), answersOf());
    expect(calls).not.toContain('run');
  });
});

describe('a phone that comes from version 3', () => {
  const saved = (othersRight: boolean) => test.db.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', ['fitnotes', JSON.stringify({
    ...answersOf(), othersRight, seen: data.exercises.map(({ id }) => keyOf(id)),
  })]);
  const all = () => importFitnotes(test.db, data, new Map([
    ...KEPT.map((id) => {
      const becomes = BECOMES[id];
      return [id, becomes.to === 'library' ? becomes.exerciseId : 'new'] as const;
    }),
    [LOST, 'skip'] as const,
  ]), ZONE, { own: new Map([ODD, ROW].map((id) => [id, BECOMES[id] as Extract<Becomes, { to: 'own' }>])), home: new Set([HOME_PUSH]) });

  it.each([true, false])('with answers and nothing imported goes on with them (looked through: %s)', async (othersRight) => {
    await saved(othersRight);
    expect(await says()).toBe('Choose the same file again to go on. Your answers are kept.');
    const answers = await readAnswers(test.db, data);
    expect(answers).toEqual(answersOf());
    const rows = await list(answers);
    expect(progressText(progressOf(rows))).toBe('Nothing imported yet');
    expect(blockedBy(rows, answers, data)).toBeNull();
    expect((await one(BLUE, answers)).sets).toBe(6);
  });

  it('with everything imported has it all as imported, and one can be taken back', async () => {
    await saved(true);
    await all();
    const before = await tables();
    expect(await says()).toBeNull();
    const answers = await readAnswers(test.db, data);
    expect(progressText(progressOf(await list(answers)))).toBe('9 of 10 imported');
    expect(await rest(answers)).toMatchObject({ sets: 0, bodyWeights: 0, there: 48, differing: 0 });
    expect(await tables()).toEqual(before);
    await back(ODD, answers);
    await one(ODD, answers);
    expect(await tables()).toEqual(before);
  });

  it('with an import that was taken back starts with its answers', async () => {
    await saved(true);
    await all();
    await removeFitnotes(test.db);
    expect(await says()).toBe('Choose the same file again to go on. Your answers are kept.');
    const answers = await readAnswers(test.db, data);
    expect((await list(answers)).every(({ state }) => state === 'new' || state === 'nothing')).toBe(true);
    for (const id of ALL) await one(id, answers);
    const first = await fresh();
    await rest(answers, first);
    expect(await tables()).toEqual(await tables(first));
  });
});
