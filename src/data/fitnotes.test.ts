import { beforeEach, describe, expect, it } from 'vitest';
import type { Candidate } from '../core/next';
import type { Measure } from '../core/types';
import type { Db, SqlValue } from './db';
import library from '../library/exercises.json';
import { ChoiceError, importFitnotes, matchExercises, NotFitnotesError, readFitnotes, readImported, removeFitnotes } from './fitnotes';
import type { FitnotesData, ImportMore, ImportResult } from './fitnotes';
import { openNodeDb } from './nodeDb';
import { migrate } from './schema';
import { createStore } from './store';
import type { Store } from './store';
import { watchDb } from './watchDb';

// A small database shaped like a FitNotes backup, with made-up data.
const FITNOTES_TABLES: Record<string, string> = {
  exercise: '_id INTEGER PRIMARY KEY, name TEXT, exercise_type_id INTEGER',
  training_log: `_id INTEGER PRIMARY KEY, exercise_id INTEGER, date TEXT, metric_weight REAL, reps INTEGER,
    duration_seconds INTEGER, distance REAL`,
  Measurement: '_id INTEGER PRIMARY KEY, name TEXT, unit_id INTEGER',
  MeasurementUnit: '_id INTEGER PRIMARY KEY, short_name TEXT',
  MeasurementRecord: '_id INTEGER PRIMARY KEY, measurement_id INTEGER, date TEXT, time TEXT, value REAL',
};

let source: Db;

async function insert(table: string, row: Record<string, SqlValue>): Promise<void> {
  const columns = Object.keys(row);
  await source.run(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    Object.values(row));
}

async function fitnotes(tables: Record<string, string> = FITNOTES_TABLES): Promise<Db> {
  const db = openNodeDb();
  for (const [table, columns] of Object.entries(tables)) await db.run(`CREATE TABLE ${table} (${columns})`);
  return db;
}

const sourceExercise = (id: number, name: string, type = 0) =>
  insert('exercise', { _id: id, name, exercise_type_id: type });

const sourceSet = (id: number, more: Record<string, SqlValue> = {}) => insert('training_log', {
  _id: id, exercise_id: 1, date: '2026-03-02', metric_weight: 20, reps: 10, duration_seconds: 0, ...more,
});

const sourceWeight = (id: number, more: Record<string, SqlValue> = {}) => insert('MeasurementRecord', {
  _id: id, measurement_id: 1, date: '2026-03-02', time: '07:15:00', value: 150.5, ...more,
});

let target: Db;
let store: Store;

async function exercise(id: string, kind: string): Promise<void> {
  await store.put('exercises', { id, name: id, kind, measure: 'reps', everywhere: 1 });
}

beforeEach(async () => {
  source = await fitnotes();
  await insert('MeasurementUnit', { _id: 1, short_name: 'lbs' });
  await insert('MeasurementUnit', { _id: 2, short_name: 'kgs' });
  await insert('MeasurementUnit', { _id: 3, short_name: 'cm' });
  await insert('Measurement', { _id: 1, name: 'Bodyweight', unit_id: 1 });
  await insert('Measurement', { _id: 2, name: 'Waist', unit_id: 3 });

  target = openNodeDb();
  await migrate(target);
  let ids = 0;
  store = createStore(target, { now: () => 5000, newId: () => `id-${++ids}` });
  await exercise('bench', 'barbell');
  await exercise('legPress', 'machine');
  await exercise('pulldown', 'cable');
});

type Row = Record<string, string | number | null>;
type Choices = Record<number, string>;
const rows = (table: string): Promise<Row[]> => target.all<Row>(`SELECT * FROM ${table} ORDER BY id`);
const row = async (table: string, id: string): Promise<Row> =>
  (await target.all<Row>(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0];
const ids = async (table: string): Promise<unknown[]> => (await rows(table)).map((r) => r.id);
const IMPORTED_TABLES = ['exercises', 'machines', 'workouts', 'sets', 'body_weights'];
const snapshot = () => Promise.all(IMPORTED_TABLES.map(rows));

const map = (choices: Choices) => new Map(Object.entries(choices).map(([id, choice]) => [Number(id), choice]));

const run = async (choices: Choices, timeZone = 'UTC', more: ImportMore = {}) =>
  importFitnotes(target, await readFitnotes(source), map(choices), timeZone, more);

/** One made-up exercise, with the given set ids on one day. */
async function benchSets(...setIds: number[]): Promise<void> {
  await sourceExercise(1, 'Flat Press');
  for (const id of setIds) await sourceSet(id);
}

describe('readFitnotes', () => {
  const firstSet = async () => (await readFitnotes(source)).sets[0];

  it('turns kilograms into pounds', async () => {
    await benchSets();
    await sourceSet(1, { metric_weight: 61.234945 });
    expect((await firstSet()).weightLb).toBe(135);
  });

  it('rounds pounds to the nearest half', async () => {
    await benchSets();
    await sourceSet(1, { metric_weight: 10.1 });          // 22.27 lb
    expect((await firstSet()).weightLb).toBe(22.5);
  });

  it('keeps no distance, says so for one counted in reps, and is quiet about a hold', async () => {
    await sourceExercise(1, 'Wall Hold', 1);
    await sourceSet(1, { reps: 0, duration_seconds: 30, distance: 5 });
    await sourceExercise(2, 'Sled Push');
    await sourceSet(2, { exercise_id: 2, distance: 20 });
    const { exercises, sets } = await readFitnotes(source);
    expect(exercises[0]).not.toHaveProperty('notKept');
    expect(exercises[1].notKept).toEqual({ sets: 0, distances: 1 });
    expect(sets).toMatchObject([{ seconds: 30, reps: null }, { reps: 10, seconds: null }]);
  });

  it.each([
    ['only a distance', { reps: 0, distance: 500 }],
    ['only seconds', { reps: 0, duration_seconds: 60 }],
    ['seconds and no rep count', { reps: null, duration_seconds: 60 }],
  ])('says that a set with %s is not kept, and never makes it one of 0 reps', async (_, more) => {
    await benchSets(1);
    await sourceSet(2, more);
    const { exercises, sets } = await readFitnotes(source);
    expect(exercises).toEqual([{ id: 1, name: 'Flat Press', measure: 'reps', sets: 2, notKept: { sets: 1, distances: 0 } }]);
    expect(sets[1]).toMatchObject({ id: 2, reps: null, seconds: null });
  });

  it('reads a set of 0 reps as it is', async () => {
    await benchSets();
    await sourceSet(1, { reps: 0 });
    expect(await firstSet()).toMatchObject({ reps: 0 });
  });

  it('reads a backup from before there were distances', async () => {
    source = await fitnotes({ ...FITNOTES_TABLES, training_log: FITNOTES_TABLES.training_log.replace(', distance REAL', '') });
    await benchSets(1);
    expect(await firstSet()).toMatchObject({ reps: 10 });
  });

  it('reads a missing weight as 0', async () => {
    await benchSets();
    await sourceSet(1, { metric_weight: null });
    expect((await firstSet()).weightLb).toBe(0);
  });

  it('reads a hold as seconds with no reps', async () => {
    await sourceExercise(1, 'Wall Hold', 1);
    await sourceSet(1, { reps: 0, duration_seconds: 75 });
    const data = await readFitnotes(source);
    expect(data.sets[0]).toMatchObject({ seconds: 75, reps: null });
    expect(data.exercises[0].measure).toBe('time');
  });

  it('reads a counted set as reps with no seconds', async () => {
    await benchSets(1);
    expect(await firstSet()).toMatchObject({ id: 1, exerciseId: 1, date: '2026-03-02', reps: 10, seconds: null });
  });

  it('lists only exercises with sets, and how many each has', async () => {
    await benchSets(1, 2);
    await sourceExercise(2, 'Never Done');
    expect((await readFitnotes(source)).exercises).toEqual([{ id: 1, name: 'Flat Press', measure: 'reps', sets: 2 }]);
  });

  it('reads body weights in their own unit, and no other measurement', async () => {
    await sourceWeight(1);
    await sourceWeight(2, { measurement_id: 2 });
    expect((await readFitnotes(source)).bodyWeights)
      .toEqual([{ id: 1, date: '2026-03-02', time: '07:15:00', value: 150.5, unit: 'lb' }]);
  });

  it('reads kilogram body weights', async () => {
    await source.run('UPDATE Measurement SET unit_id = 2 WHERE _id = 1');
    await sourceWeight(1);
    expect((await readFitnotes(source)).bodyWeights[0].unit).toBe('kg');
  });

  it.each([['Home Old', true], ['At home', true], ['HOME', true], ['Chest', undefined], [null, undefined]])(
    'reads an exercise of the category %j as done at home: %j', async (category, home) => {
      source = await fitnotes({
        ...FITNOTES_TABLES, exercise: `${FITNOTES_TABLES.exercise}, category_id INTEGER`, Category: '_id INTEGER PRIMARY KEY, name TEXT',
      });
      await insert('Category', { _id: 4, name: category });
      await insert('exercise', { _id: 1, name: 'Flat Press', exercise_type_id: 0, category_id: 4 });
      await sourceSet(1);
      expect((await readFitnotes(source)).exercises[0].home).toBe(home);
    });

  const refused = () => expect(readFitnotes(source)).rejects.toThrow(NotFitnotesError);
  const reason = () => readFitnotes(source).then(() => null, (error: Error) => error.message);

  it('says in plain words why it refuses a file', async () => {
    await benchSets();
    await sourceSet(1, { date: '2026-13-01' });
    expect(await reason()).toBe('This file is damaged: 1 row has a bad date.');
    await source.run('DELETE FROM training_log');
    await sourceSet(2, { reps: -1, date: '2026-03-05' });
    expect(await reason()).toBe('This file is damaged: 1 row has a bad rep count, on 2026-03-05.');
    await sourceSet(3, { metric_weight: -1, date: '2026-03-03' });
    await sourceSet(4);
    await sourceWeight(1, { value: 0, date: '2026-03-04' });
    expect(await reason()).toBe('This file is damaged: 3 rows are bad, the first on 2026-03-03 with a bad weight.');
    source = openNodeDb();
    expect(await reason()).toBe('RepLog does not know this file. It takes its own exports, FitNotes backups, and the CSV files of Strong and Hevy.');
    const answersWrong: Db = { ...source, all: async (sql, params) => (sql.includes('quick_check') ? [{ quick_check: 'row 3 missing' }] as never[] : source.all(sql, params)) };
    await expect(readFitnotes(answersWrong)).rejects.toThrow('This file is damaged and cannot be read.');
    const broken = watchDb(source, () => { throw new Error('Error code 11: database disk image is malformed'); });
    await expect(readFitnotes(broken)).rejects.toThrow('This file is damaged and cannot be read.');
  });

  it.each(Object.keys(FITNOTES_TABLES))('refuses a database without %s', async (missing) => {
    const { [missing]: _, ...others } = FITNOTES_TABLES;
    source = await fitnotes(others);
    await refused();
  });

  it('refuses a table with a needed column missing', async () => {
    source = await fitnotes({
      ...FITNOTES_TABLES,
      training_log: '_id INTEGER, exercise_id INTEGER, date TEXT, metric_weight REAL, reps INTEGER',
    });
    await refused();
  });

  it.each(['2026-02-30', '2026-3-2', '', null])('refuses the set date %j', async (date) => {
    await benchSets();
    await sourceSet(1, { date });
    await refused();
  });

  it.each([
    ['weight', { metric_weight: 'heavy' }],
    ['rep count', { reps: 'many' }],
    ['missing rep count', { reps: null }],
    ['fraction of a rep', { reps: 7.5 }],
    ['rep count below 0', { reps: -1 }],
    ['rep count too large to be exact', { reps: 2 ** 60 }],
    ['weight below 0', { metric_weight: -0.1 }],
    ['date before 1970', { date: '1969-12-31' }],
  ])('refuses a set with a bad %s', async (_, bad) => {
    await benchSets();
    await sourceSet(1, bad);
    await refused();
  });

  it('refuses a hold with a bad duration', async () => {
    await sourceExercise(1, 'Wall Hold', 1);
    await sourceSet(1, { duration_seconds: 'long' });
    await refused();
  });

  it('refuses a hold of less than 0 seconds', async () => {
    await sourceExercise(1, 'Wall Hold', 1);
    await sourceSet(1, { duration_seconds: -1 });
    await refused();
  });

  it('refuses a hold of a fraction of a second', async () => {
    await sourceExercise(1, 'Wall Hold', 1);
    await sourceSet(1, { duration_seconds: 30.5 });
    await refused();
  });

  it('refuses a set of an exercise that is not there, rather than leave it out', async () => {
    await sourceSet(1, { exercise_id: 9 });
    await refused();
  });

  it.each([
    ['date', { date: '2026-13-01' }],
    ['time', { time: '25:00:00' }],
    ['value', { value: 'light' }],
    ['value of 0', { value: 0 }],
    ['missing value', { value: null }],
  ])('refuses a body weight with a bad %s', async (_, bad) => {
    await sourceWeight(1, bad);
    await refused();
  });

  it('refuses a body weight of a measurement that is not there', async () => {
    await sourceWeight(1, { measurement_id: 9 });
    await refused();
  });

  it('refuses a body weight in an unknown unit', async () => {
    await source.run('UPDATE Measurement SET unit_id = 3 WHERE _id = 1');
    await sourceWeight(1);
    await refused();
  });
});

describe('matchExercises', () => {
  const candidate = (name: string, common = 1): Candidate =>
    ({ id: name, name, primary: [], secondary: [], common });
  const match = (name: string, ...library: (Candidate & { measure?: Measure })[]) => matchExercises(
    { exercises: [{ id: 7, name, measure: 'reps', sets: 1 }], sets: [], bodyWeights: [] }, library)[0];

  it('is sure across spelling, case and plurals', () => {
    expect(match('Seated Dumbell Curl', candidate('Seated Dumbbell Curls')))
      .toEqual({ fitnotesId: 7, name: 'Seated Dumbell Curl', exerciseId: 'Seated Dumbbell Curls', sure: true });
  });

  it.each([
    ['Crunches', 'Crunch'],
    ['Cable Flies', 'Cable Fly'],
    ['Cable Flyes', 'Cable Fly'],
    ['Floor Presses', 'Floor Press'],
    ['Stepups', 'Step-Up'],
    ['Chin Ups', 'Chin-Up'],
    ['Kneeling Cable Pull Down', 'Kneeling Cable Pulldown'],
    ['Situp', 'Sit-Up'],
    ['Farmers Walk', "Farmer's Walk"],
    ['Dead Lifts', 'Deadlift'],
    ['Dumbells Row', 'Dumbbell Rows'],
  ])('takes %s for %s', (name, other) => {
    expect(match(name, candidate(other)).sure).toBe(true);
  });

  const HINTED = ['Hip Thrust Machine', 'Barbell Hip Thrust', 'Back Extension Machine', 'Back Extension', 'Dumbbell Wrist Curl', 'Lat Pulldown', 'Pull-Up'];
  const IDS: Record<string, string> = {
    'Hip Thrust Machine': 'Machine_Hip_Thrust', 'Back Extension Machine': 'Machine_Back_Extension',
    'Dumbbell Wrist Curl': 'Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench', 'Lat Pulldown': 'Wide-Grip_Lat_Pulldown',
  };
  const hinted = (name: string) => match(name, ...HINTED.map((one) => ({ ...candidate(one), id: IDS[one] ?? one })));

  it.each([
    ['Hip Thrusts', 'Machine_Hip_Thrust', true],
    ['hip thrust', 'Machine_Hip_Thrust', true],
    ['Back Extension', 'Machine_Back_Extension', true],
    ['Front Pull Down', 'Wide-Grip_Lat_Pulldown', true],
    ['Squeeze', 'Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench', false],
  ])('knows what %s is', (name, exerciseId, sure) => {
    expect(hinted(name)).toMatchObject({ exerciseId, sure });
  });

  it.each([
    ['Seated Dumbbell Press', 'Dumbbell_Shoulder_Press'],
    ['Standing Dumbbell Press', 'Dumbbell_Shoulder_Press'],
    ['One-Arm Standing Dumbbell Press', 'Dumbbell_Shoulder_Press'],
    ['Smith Machine Overhead Press', 'Smith_Machine_Overhead_Shoulder_Press'],
    ['Rear Delt Machine Fly', 'Reverse_Machine_Flyes'],
    ['Seated Machine Fly', 'Butterfly'],
    ['Decline Barbell Bench Press', 'Decline_Barbell_Bench_Press'],
    ['Incline Dumbbell Bench Press', 'Incline_Dumbbell_Press'],
    ['EZ-Bar Skullcrusher', 'EZ-Bar_Skullcrusher'],
    ['Lying Triceps Extension', 'EZ-Bar_Skullcrusher'],
    ['Dumbbell Concentration Curl', 'Concentration_Curls'],
    ['Dumbbell Hammer Curl', 'Hammer_Curls'],
    ['EZ-Bar Preacher Curl', 'Preacher_Curl'],
    ['Seated Machine Curl', 'Machine_Bicep_Curl'],
    ['Barbell Front Squat', 'Front_Barbell_Squat'],
    ['Neutral Chin Up', 'V-Bar_Pullup'],
    // It can be either, so the more common one.
    ['Dumbbell Press', 'Dumbbell_Bench_Press'],
  ])('takes %s of FitNotes for the right one, and still asks', (name, exerciseId) => {
    const named = library.map((one) => ({ ...one, measure: one.measure as Measure }));
    expect(matchExercises({ exercises: [{ id: 7, name, measure: 'reps', sets: 1 }], sets: [], bodyWeights: [] }, named)[0]).toMatchObject({ exerciseId, sure: false });
  });

  it('leaves out Forearm Pull-ups', () => {
    expect(hinted('Forearm Pull-ups')).toEqual({ fitnotesId: 7, name: 'Forearm Pull-ups', exerciseId: null, sure: true, leftOut: true });
  });

  it('goes by the name when the library lacks what a hint says', () => {
    expect(match('Back Extension', candidate('Back Extension'))).toMatchObject({ exerciseId: 'Back Extension', sure: true });
  });

  it('matches only what is measured the same way', () => {
    const timed = { ...candidate('Plank'), measure: 'time' as const };
    expect(match('Plank', timed).exerciseId).toBeNull();
    expect(match('Plank', timed, { ...candidate('High Plank', 2), measure: 'reps' as const })).toMatchObject({ exerciseId: 'High Plank', sure: false });
  });

  it('gives no match for an unrelated name', () => {
    expect(match('Wiggle', candidate('Seated Dumbbell Curls'))).toMatchObject({ exerciseId: null, sure: false });
  });

  it('offers an unsure match when half of the combined words are shared', () => {
    expect(match('Rope Row', candidate('Kneeling Rope Row Machine')))
      .toMatchObject({ exerciseId: 'Kneeling Rope Row Machine', sure: false });
  });

  it('offers nothing when less than half are shared', () => {
    // Two words of five, and one of three.
    expect(match('Rope Row', candidate('Very Wide Rope Row Machine'), candidate('Rope Curl')).exerciseId)
      .toBeNull();
  });

  it('prefers the closer name to the more common one', () => {
    expect(match('Rope Row', candidate('Kneeling Rope Row', 1), candidate('Rope Row', 2)).exerciseId)
      .toBe('Rope Row');
  });

  it('settles a tie by the more common exercise', () => {
    expect(match('Rope Row', candidate('Low Rope Row', 2), candidate('High Rope Row', 1)).exerciseId)
      .toBe('High Rope Row');
  });
});

const NOTHING: ImportResult = { workouts: 0, sets: 0, bodyWeights: 0, leftOut: new Map(), there: 0, onDeletedDay: 0, differing: 0 };

describe('importFitnotes', () => {
  it('counts every set of the file once', async () => {
    await benchSets(1, 2, 3, 4);
    await sourceSet(5, { date: '2026-03-04' });
    await sourceExercise(2, 'Odd Thing');
    await sourceSet(6, { exercise_id: 2 });
    await run({ 1: 'bench', 2: 'skip' });
    await store.put('sets', { id: 'fn-set-1', reps: 3 });
    await store.remove('sets', 'fn-set-2');
    await store.remove('workouts', 'fn-w-2026-03-04');
    await sourceSet(7);
    expect(await run({ 1: 'bench', 2: 'skip' }))
      .toEqual({ ...NOTHING, sets: 1, leftOut: new Map([[2, 1]]), there: 2, differing: 2, onDeletedDay: 1 });
  });

  it('counts a set that is here on another exercise than now chosen as different', async () => {
    await benchSets(1);
    await run({ 1: 'bench' });
    expect(await run({ 1: 'legPress' })).toEqual({ ...NOTHING, differing: 1 });
    expect(await run({ 1: 'skip' })).toEqual({ ...NOTHING, differing: 1 });
  });

  it('never saves a set without reps or seconds, and puts nothing at Home for one', async () => {
    await sourceExercise(1, 'Rower');
    await sourceSet(1, { reps: 0, distance: 500 });
    await sourceSet(2, { reps: null, duration_seconds: 60, date: '2026-03-04' });
    expect(await run({ 1: 'legPress' }, 'UTC', { home: new Set([1]) })).toEqual({ ...NOTHING, leftOut: new Map([[1, 2]]) });
    expect(await rows('sets')).toEqual([]);
    expect(await rows('workouts')).toEqual([]);
    expect(await rows('exercise_gyms')).toEqual([]);
  });

  it('counts the sets and body weights it adds, and the sets it skips', async () => {
    await benchSets(1, 2);
    await sourceExercise(2, 'Odd Thing');
    await sourceSet(3, { exercise_id: 2 });
    await sourceWeight(1);
    expect(await run({ 1: 'bench', 2: 'skip' })).toEqual({ ...NOTHING, workouts: 1, sets: 2, bodyWeights: 1, leftOut: new Map([[2, 1]]) });
    expect(await ids('sets')).toEqual(['fn-set-1', 'fn-set-2']);
    expect(await ids('body_weights')).toEqual(['fn-bw-1']);
  });

  it('writes a set as it was, with no suggestion', async () => {
    await benchSets(1);
    await run({ 1: 'bench' });
    expect(await row('sets', 'fn-set-1')).toMatchObject({
      workout_id: 'fn-w-2026-03-02', exercise_id: 'bench', machine_id: null, position: 0,
      weight: 44, unit: 'lb', reps: 10, seconds: null, suggested_reps: null, deleted: 0,
    });
  });

  it.each<[string, string, string]>([
    ['shortens a name that is too long', 'x'.repeat(2001), 'x'.repeat(2000)],
    ['never cuts an emoji in half', `${'x'.repeat(1999)}💪`, 'x'.repeat(1999)],
    ['keeps an emoji that just fits', `${'x'.repeat(1998)}💪`, `${'x'.repeat(1998)}💪`],
    ['cleans half an emoji', 'a\ud800b', 'a\ufffdb'],
  ])('%s', async (_, name, stored) => {
    const set = { date: '2026-03-02', weightLb: 20, reps: 5, seconds: null };
    await importFitnotes(target, {
      exercises: [{ id: 1, name, measure: 'reps', sets: 1 }, { id: 2, name, measure: 'reps', sets: 1 }],
      sets: [{ ...set, id: 1, exerciseId: 1 }, { ...set, id: 2, exerciseId: 2 }],
      bodyWeights: [],
    }, map({ 1: 'new', 2: 'legPress' }), 'UTC');
    expect((await row('exercises', 'fn-ex-1')).name).toBe(stored);
    expect((await row('machines', 'fn-m-2')).model).toBe(stored);
  });

  it('writes a hold with its seconds', async () => {
    await sourceExercise(1, 'Wall Hold', 1);
    await sourceSet(1, { reps: 0, duration_seconds: 75 });
    await run({ 1: 'new' });
    expect(await row('sets', 'fn-set-1')).toMatchObject({ reps: null, seconds: 75 });
  });

  it('makes one ended workout with no gym for each date, at noon', async () => {
    await benchSets(1, 2);
    await sourceSet(3, { date: '2026-03-04' });
    await run({ 1: 'bench' });
    const noon = Date.UTC(2026, 2, 2, 12);
    expect(await ids('workouts')).toEqual(['fn-w-2026-03-02', 'fn-w-2026-03-04']);
    expect(await row('workouts', 'fn-w-2026-03-02'))
      .toMatchObject({ gym_id: null, date: '2026-03-02', started_at: noon, ended_at: noon + 1 });
    expect((await rows('sets')).map((s) => s.logged_at)).toEqual([noon, noon + 1, Date.UTC(2026, 2, 4, 12)]);
  });

  it.each([
    ['America/New_York', '2026-03-08', '2026-03-08T16:00:00Z'],
    ['America/New_York', '2026-11-01', '2026-11-01T17:00:00Z'],
    ['Australia/Sydney', '2026-10-04', '2026-10-04T01:00:00Z'],
    ['Asia/Kolkata', '2026-03-02', '2026-03-02T06:30:00Z'],
  ])('takes noon in %s on %s', async (timeZone, date, noon) => {
    await benchSets();
    await sourceSet(1, { date });
    await run({ 1: 'bench' }, timeZone);
    expect((await row('sets', 'fn-set-1')).logged_at).toBe(Date.parse(noon));
  });

  it.each([
    ['before the clocks go forward', '2026-03-08', '01:30:00', '2026-03-08T06:30:00Z'],
    ['in the hour that is missed', '2026-03-08', '02:30:00', '2026-03-08T07:30:00Z'],
    ['after the clocks go forward', '2026-03-08', '03:30:15', '2026-03-08T07:30:15Z'],
    ['before the clocks go back', '2026-11-01', '00:30:00', '2026-11-01T04:30:00Z'],
    ['in the hour that comes twice, taking the first', '2026-11-01', '01:30:00', '2026-11-01T05:30:00Z'],
    ['after the clocks go back', '2026-11-01', '03:00:00', '2026-11-01T08:00:00Z'],
  ])('times a body weight %s', async (_, date, time, moment) => {
    await sourceWeight(1, { date, time });
    await run({}, 'America/New_York');
    expect(await row('body_weights', 'fn-bw-1'))
      .toMatchObject({ date, value: 150.5, unit: 'lb', measured_at: Date.parse(moment) });
  });

  it('times a body weight just before a change in a zone far ahead of UTC', async () => {
    await sourceWeight(1, { date: '2026-10-04', time: '01:30:00' });
    await run({}, 'Australia/Sydney');
    expect((await row('body_weights', 'fn-bw-1')).measured_at).toBe(Date.parse('2026-10-03T15:30:00Z'));
  });

  it('orders a day by FitNotes id, counting across exercises', async () => {
    await benchSets();
    await sourceExercise(2, 'Odd Thing');
    await sourceSet(3);
    await sourceSet(1);
    await sourceSet(2, { exercise_id: 2 });
    const data = await readFitnotes(source);
    data.sets.reverse();
    await importFitnotes(target, data, map({ 1: 'bench', 2: 'new' }), 'UTC');
    expect((await rows('sets')).map((s) => [s.id, s.position]))
      .toEqual([['fn-set-1', 0], ['fn-set-2', 1], ['fn-set-3', 2]]);
  });

  it('puts a set added to a day after those already there', async () => {
    await benchSets(1, 2, 3);
    await run({ 1: 'bench' });
    await source.run('DELETE FROM training_log WHERE _id = 2');
    await sourceSet(4);
    await run({ 1: 'bench' });
    expect((await row('sets', 'fn-set-4')).position).toBe(3);
  });

  it('does not repeat a position taken by a set added by hand', async () => {
    await benchSets(1);
    await run({ 1: 'bench' });
    await store.logSet({
      workoutId: 'fn-w-2026-03-02', exerciseId: 'bench', machineId: null, weight: 50, unit: 'lb', reps: 5,
      seconds: null, suggestedReps: null,
    });
    await sourceSet(2);
    await sourceSet(3);
    await run({ 1: 'bench' });
    expect([(await row('sets', 'fn-set-2')).position, (await row('sets', 'fn-set-3')).position]).toEqual([2, 3]);
  });

  it('does not repeat a position after sets are reordered', async () => {
    await benchSets(1, 2);
    await run({ 1: 'bench' });
    await store.put('sets', { id: 'fn-set-1', position: 1 });
    await store.put('sets', { id: 'fn-set-2', position: 0 });
    await sourceSet(3);
    await run({ 1: 'bench' });
    expect((await row('sets', 'fn-set-3')).position).toBe(2);
  });

  it('gives a set skipped earlier its own place in the day', async () => {
    await benchSets(1, 3);
    await sourceExercise(2, 'Odd Thing');
    await sourceSet(2, { exercise_id: 2 });
    await run({ 1: 'bench', 2: 'skip' });
    await run({ 1: 'bench', 2: 'bench' });
    expect((await rows('sets')).map((s) => s.position)).toEqual([0, 1, 2]);
  });

  it('marks every imported row as changed, but older than any edit', async () => {
    await benchSets(1);
    await sourceExercise(2, 'Odd Thing');
    await sourceSet(2, { exercise_id: 2 });
    await sourceSet(3);
    await sourceWeight(1);
    await run({ 1: 'legPress', 2: 'new' });
    const imported = (await snapshot()).flat().filter((r) => String(r.id).startsWith('fn-'));
    expect(imported).toHaveLength(7);                     // exercise, machine, workout, 3 sets, weight
    for (const r of imported) expect(r, String(r.id)).toMatchObject({ updated_at: 0, dirty: 1 });
  });

  it('keeps a new exercise under its own name', async () => {
    await sourceExercise(1, 'Wall Hold', 1);
    await sourceSet(1, { duration_seconds: 30 });
    await run({ 1: 'new' });
    expect(await row('exercises', 'fn-ex-1')).toMatchObject({
      name: 'Wall Hold', kind: 'other', measure: 'time', everywhere: 1, custom: 1,
      primary_muscles: '[]', secondary_muscles: '[]',
    });
    expect((await row('sets', 'fn-set-1')).exercise_id).toBe('fn-ex-1');
  });

  it('leaves a new exercise as the owner has since changed it', async () => {
    await benchSets(1);
    await run({ 1: 'new' });
    await store.put('exercises', { id: 'fn-ex-1', name: 'Renamed' });
    await sourceSet(2);
    await run({ 1: 'new' });
    expect((await row('exercises', 'fn-ex-1')).name).toBe('Renamed');
    expect((await row('sets', 'fn-set-2')).exercise_id).toBe('fn-ex-1');
  });

  it.each(['machine', 'cable'])('uses a machine for a new exercise since made a %s one', async (kind) => {
    await benchSets(1);
    await run({ 1: 'new' });
    await store.put('exercises', { id: 'fn-ex-1', kind });
    await sourceSet(2);
    await run({ 1: 'new' });
    expect(await row('machines', 'fn-m-1')).toMatchObject({ exercise_id: 'fn-ex-1', name: null, model: 'Flat Press', deleted: 0 });
    expect((await row('sets', 'fn-set-2')).machine_id).toBe('fn-m-1');
  });

  const pressWeights = async (machineId: string) =>
    (await store.history({ exerciseId: 'legPress', machineId }, 'lb')).map((s) => s.sets.map((set) => set.weight));

  it.each(['legPress', 'pulldown'])('puts sets of %s on a machine named as its exercise, in no gym', async (chosen) => {
    const name = ' Blue  press (row 2) ';
    await sourceExercise(1, name);
    await sourceSet(1);
    await run({ 1: chosen });
    expect(await rows('machines')).toMatchObject([{ id: 'fn-m-1', exercise_id: chosen, name: null, model: name }]);
    expect((await row('sets', 'fn-set-1')).machine_id).toBe('fn-m-1');
    expect(await rows('machine_gyms')).toEqual([]);
    expect(await store.machinesAt(chosen, null)).toMatchObject([{ id: 'fn-m-1', name: chosen }]);
    expect((await store.machineNames()).get('fn-m-1')).toMatchObject({ name: chosen, inFile: name });
  });

  it('gives two FitNotes exercises of one exercise a machine each, with separate histories', async () => {
    await sourceExercise(1, 'Press Blue');
    await sourceExercise(2, 'Press Red');
    await sourceSet(1);
    await sourceSet(2, { exercise_id: 2, metric_weight: 40 });
    await sourceSet(3);
    await run({ 1: 'legPress', 2: 'legPress' });
    expect((await store.machinesAt('legPress', null)).map(({ id, name }) => [id, name]))
      .toEqual([['fn-m-1', 'legPress'], ['fn-m-2', 'legPress']]);
    expect([...(await store.machineNames()).values()].map(({ inFile }) => inFile)).toEqual(['Press Blue', 'Press Red']);
    expect(await pressWeights('fn-m-1')).toEqual([[44, 44]]);
    expect(await pressWeights('fn-m-2')).toEqual([[88]]);
  });

  it('never renames a machine that the owner renamed', async () => {
    await benchSets(1);
    await run({ 1: 'legPress' });
    await store.put('machines', { id: 'fn-m-1', name: 'Mine' });
    await sourceSet(2);
    await run({ 1: 'legPress' });
    expect(await rows('machines')).toMatchObject([{ id: 'fn-m-1', name: 'Mine', updated_at: 5000 }]);
    expect(await pressWeights('fn-m-1')).toEqual([[44, 44]]);
  });

  it('leaves a deleted machine deleted when there are no new sets', async () => {
    await benchSets(1);
    await run({ 1: 'legPress' });
    await store.remove('machines', 'fn-m-1');
    await run({ 1: 'legPress' });
    expect(await row('machines', 'fn-m-1')).toMatchObject({ deleted: 1 });
  });

  it('uses a machine of the new exercise after a change of match, and the first one after a change back', async () => {
    await benchSets(1);
    await run({ 1: 'legPress' });
    await sourceSet(2);
    await run({ 1: 'pulldown' });
    await sourceSet(3);
    await run({ 1: 'pulldown' });
    await sourceSet(4);
    await run({ 1: 'legPress' });
    expect((await rows('sets')).map((s) => [s.exercise_id, s.machine_id])).toEqual([
      ['legPress', 'fn-m-1'], ['pulldown', 'fn-m-1|pulldown'], ['pulldown', 'fn-m-1|pulldown'], ['legPress', 'fn-m-1'],
    ]);
    expect(await rows('machines')).toMatchObject([
      { id: 'fn-m-1', exercise_id: 'legPress', model: 'Flat Press' },
      { id: 'fn-m-1|pulldown', exercise_id: 'pulldown', model: 'Flat Press' },
    ]);
  });

  it('does not touch the deleted machine of another exercise', async () => {
    await benchSets(1);
    await run({ 1: 'legPress' });
    await store.remove('machines', 'fn-m-1');
    await sourceSet(2);
    await run({ 1: 'pulldown' });
    expect(await row('machines', 'fn-m-1')).toMatchObject({ exercise_id: 'legPress', deleted: 1 });
    expect((await row('sets', 'fn-set-2')).machine_id).toBe('fn-m-1|pulldown');
  });

  it('never uses a machine that the owner moved to another exercise', async () => {
    await benchSets(1);
    await run({ 1: 'legPress' });
    await store.put('machines', { id: 'fn-m-1', exercise_id: 'pulldown' });
    await store.put('machines', { id: 'fn-m-1|legPress', exercise_id: 'pulldown' });
    await sourceSet(2);
    await run({ 1: 'legPress' });
    const { machine_id: machineId } = await row('sets', 'fn-set-2');
    expect(await row('machines', String(machineId))).toMatchObject({ exercise_id: 'legPress' });
  });

  it('gives a free weight no machine', async () => {
    await benchSets(1);
    await run({ 1: 'bench' });
    expect(await rows('machines')).toEqual([]);
  });

  it('adds nothing the second time', async () => {
    await benchSets(1, 2);
    await sourceWeight(1);
    await run({ 1: 'legPress' });
    const before = await snapshot();
    expect(await run({ 1: 'legPress' })).toEqual({ ...NOTHING, there: 2 });
    expect(await snapshot()).toEqual(before);
  });

  it('keeps an edit and a deletion when importing again', async () => {
    await benchSets(1, 2);
    await sourceWeight(1);
    await run({ 1: 'bench' });
    await store.put('sets', { id: 'fn-set-1', reps: 3 });
    await store.remove('sets', 'fn-set-2');
    await store.remove('body_weights', 'fn-bw-1');
    const before = await snapshot();
    await run({ 1: 'bench' });
    expect(await snapshot()).toEqual(before);
  });

  it.each(['new', 'legPress'])('creates nothing for sets already there, though now mapped to %s', async (choice) => {
    await benchSets(1);
    await run({ 1: 'bench' });
    const before = await snapshot();
    await run({ 1: choice });
    expect(await snapshot()).toEqual(before);
  });

  it('makes no workout for a day whose sets are all there', async () => {
    await benchSets(1);
    await run({ 1: 'bench' });
    await target.run('DELETE FROM workouts');
    await run({ 1: 'bench' });
    expect(await rows('workouts')).toEqual([]);
  });

  it('keeps using a merged machine, whose sets show on the other', async () => {
    await benchSets(1);
    await run({ 1: 'legPress' });
    await store.put('machines', { id: 'mine', exercise_id: 'legPress', name: 'Mine' });
    await store.mergeMachines('fn-m-1', 'mine');
    await sourceSet(2);
    await run({ 1: 'legPress' });
    expect((await row('sets', 'fn-set-2')).machine_id).toBe('fn-m-1');
    expect(await pressWeights('mine')).toEqual([[44, 44]]);
  });

  it('brings back the machine that a merged one was merged into, so that new sets are seen', async () => {
    await benchSets(1);
    await run({ 1: 'legPress' });
    await store.put('machines', { id: 'mine', exercise_id: 'legPress', name: 'Mine' });
    await store.mergeMachines('fn-m-1', 'mine');
    await store.remove('machines', 'mine');
    const before = await row('machines', 'mine');
    await sourceSet(2);
    await run({ 1: 'legPress' });
    expect(await row('machines', 'mine')).toMatchObject({ deleted: 0, updated_at: Number(before.updated_at) + 1 });
    expect(await pressWeights('mine')).toEqual([[44, 44]]);
  });

  it('writes a revived machine as just newer than its deletion', async () => {
    await benchSets(1);
    await run({ 1: 'legPress' });
    await store.remove('machines', 'fn-m-1');
    await store.remove('sets', 'fn-set-1');
    const deletedAt = (await row('machines', 'fn-m-1')).updated_at as number;
    await sourceSet(2);
    await run({ 1: 'legPress' });
    expect(await row('machines', 'fn-m-1')).toMatchObject({ deleted: 0, updated_at: deletedAt + 1, dirty: 1 });
    expect((await row('sets', 'fn-set-2')).updated_at).toBe(0);
  });

  it('skips new sets on a day whose workout was deleted', async () => {
    await benchSets(1);
    await run({ 1: 'bench' });
    await store.remove('workouts', 'fn-w-2026-03-02');
    await sourceSet(2);
    await sourceSet(3, { date: '2026-03-04' });
    expect(await run({ 1: 'bench' })).toEqual({ ...NOTHING, workouts: 1, sets: 1, onDeletedDay: 2 });
    expect(await ids('sets')).toEqual(['fn-set-1', 'fn-set-3']);
  });

  it.each(['new', 'legPress'])('creates nothing for a set on a deleted day, mapped to %s', async (choice) => {
    await benchSets(1);
    await run({ 1: 'bench' });
    await store.remove('workouts', 'fn-w-2026-03-02');
    await sourceSet(2);
    const before = await snapshot();
    expect(await run({ 1: choice })).toEqual({ ...NOTHING, onDeletedDay: 2 });
    expect(await snapshot()).toEqual(before);
  });

  const refused = async (choices: Choices, message: RegExp) => {
    const data: FitnotesData = await readFitnotes(source);
    const before = await snapshot();
    const writes: string[] = [];
    const watched = watchDb(target, ({ call, sql }) => { if (call === 'run') writes.push(sql); });
    await expect(importFitnotes(watched, data, map(choices), 'UTC')).rejects.toThrow(message);
    expect(writes).toEqual([]);
    expect(await snapshot()).toEqual(before);
  };

  it('refuses a missing choice before writing', async () => {
    await benchSets(1);
    await sourceExercise(2, 'Odd Thing');
    await sourceSet(2, { exercise_id: 2 });
    await sourceWeight(1);
    await refused({ 1: 'bench' }, /No choice for "Odd Thing"/);
  });

  it('refuses an unknown exercise before writing', async () => {
    await benchSets(1);
    await sourceExercise(2, 'Odd Thing');
    await sourceSet(2, { exercise_id: 2 });
    await refused({ 1: 'bench', 2: 'nope' }, /No exercise nope/);
  });

  it('refuses a deleted exercise before writing', async () => {
    await benchSets(1);
    await store.remove('exercises', 'bench');
    await refused({ 1: 'bench' }, /No exercise bench/);
  });

  it('refuses to add sets to a new exercise that was since deleted', async () => {
    await benchSets(1);
    await run({ 1: 'new' });
    await store.remove('exercises', 'fn-ex-1');
    await sourceSet(2);
    await refused({ 1: 'new' }, /"Flat Press" was deleted/);
  });

  it('changes nothing when it fails part way', async () => {
    await benchSets(1);
    await sourceWeight(1);
    const data = await readFitnotes(source);
    const before = await snapshot();
    const failing = watchDb(target, ({ sql }) => {
      if (sql.startsWith('INSERT INTO "body_weights"')) throw new Error('disk full');
    });
    await expect(importFitnotes(failing, data, map({ 1: 'bench' }), 'UTC')).rejects.toThrow('disk full');
    expect(await snapshot()).toEqual(before);
  });

  it('writes nothing for a file without training_log', async () => {
    const { training_log: _, ...others } = FITNOTES_TABLES;
    source = await fitnotes(others);
    const before = await snapshot();
    await expect(run({})).rejects.toThrow(NotFitnotesError);
    expect(await snapshot()).toEqual(before);
  });
});

describe('importFitnotes with what the owner said', () => {
  const OWN = { name: 'My Sled', kind: 'machine' as const, muscles: ['quadriceps' as const] };
  const homeList = async () => [...(await store.listAt('home')).added];

  it('adds an own exercise with its kind and muscles', async () => {
    await benchSets(1);
    await run({ 1: 'new' }, 'UTC', { own: new Map([[1, OWN]]) });
    expect(await row('exercises', 'fn-ex-1'))
      .toMatchObject({ name: 'My Sled', kind: 'machine', primary_muscles: '["quadriceps"]', everywhere: 0, custom: 1, measure: 'reps', plates: 0 });
    expect(await rows('machines')).toMatchObject([{ id: 'fn-m-1', exercise_id: 'fn-ex-1', name: null, model: 'Flat Press' }]);
  });

  it('puts what was done at home on the list of Home, and leaves its workouts without a gym', async () => {
    await benchSets(1);
    await run({ 1: 'bench' }, 'UTC', { home: new Set([1]) });
    expect(await homeList()).toEqual(['bench']);
    expect((await row('workouts', 'fn-w-2026-03-02')).gym_id).toBeNull();
  });

  it('puts it there beside the gyms when something done at a gym became the same exercise', async () => {
    await benchSets(1);
    await sourceExercise(2, 'Gym Press');
    await sourceSet(2, { exercise_id: 2 });
    await run({ 1: 'bench', 2: 'bench' }, 'UTC', { home: new Set([1]) });
    expect(await homeList()).toEqual(['bench']);
    expect([...(await store.listAt('home')).imported]).toEqual([]);
  });

  it('counts one that is left out as neither', async () => {
    await benchSets(1);
    await sourceExercise(2, 'Gym Press');
    await sourceSet(2, { exercise_id: 2 });
    await run({ 1: 'bench', 2: 'skip' }, 'UTC', { home: new Set([1, 2]) });
    expect(await homeList()).toEqual(['bench']);
  });

  it('leaves what the owner took off the list of Home', async () => {
    await benchSets(1);
    await run({ 1: 'bench' }, 'UTC', { home: new Set([1]) });
    await store.hideAt('bench', null, 'home');
    await sourceSet(2);
    await run({ 1: 'bench' }, 'UTC', { home: new Set([1]) });
    expect(await homeList()).toEqual([]);
  });

  it('tells how far it is, up to all of it', async () => {
    await benchSets(...Array.from({ length: 1200 }, (_, i) => i + 1));
    const shares: number[] = [];
    await run({ 1: 'bench' }, 'UTC', { onShare: (share) => shares.push(share) });
    expect(shares.length).toBeGreaterThan(2);
    expect([...shares].sort((a, b) => a - b)).toEqual(shares);
    expect(shares.at(-1)).toBe(1);
  });

  it('says which choice cannot be used', async () => {
    await benchSets(1);
    await expect(run({ 1: 'nope' })).rejects.toThrow(ChoiceError);
  });

  it('imports a weight as added weight', async () => {
    await store.put('exercises', { id: 'Pullups', name: 'Pull-Up', kind: 'bodyweight' });
    await benchSets(1);
    await run({ 1: 'Pullups' });
    expect((await row('sets', 'fn-set-1')).weight).toBe(44);
  });
});

describe('removeFitnotes', () => {
  const TABLES = [...IMPORTED_TABLES, 'exercise_gyms', 'machine_gyms', 'gyms', 'settings'];
  /** What the app sees, without when it was written. */
  const live = async () => Object.fromEntries(await Promise.all(TABLES.map(async (table) => (
    [table, (await rows(table)).filter((r) => r.deleted === 0).map(({ updated_at, dirty, ...r }) => r)] as const))));
  const CHOICES = { 1: 'legPress', 2: 'new', 3: 'bench', 4: 'skip' };
  const MORE: ImportMore = {
    own: new Map([[2, { name: 'Mine', kind: 'barbell', muscles: ['chest'] }]]), home: new Set([3]),
  };
  const importAll = () => run(CHOICES, 'UTC', MORE);

  beforeEach(async () => {
    for (const [id, name] of [[1, 'Blue Press'], [2, 'Odd Thing'], [3, 'Floor Press'], [4, 'Junk']] as const) {
      await sourceExercise(id, name);
      await sourceSet(id * 10, { exercise_id: id });
      await sourceSet(id * 10 + 1, { exercise_id: id, date: '2026-03-04', reps: id });
    }
    await sourceWeight(1);
  });

  /** The tables of a new database after this import, with every column. */
  async function firstImport(choices: Choices, more: ImportMore): Promise<Record<string, Row[]>> {
    const kept = [target, store] as const;
    target = openNodeDb();
    await migrate(target);
    store = createStore(target, { now: () => 5000, newId: () => 'none' });
    await exercise('bench', 'barbell');
    await exercise('legPress', 'machine');
    await exercise('pulldown', 'cable');
    await run(choices, 'UTC', more);
    const tables = await everything();
    [target, store] = kept;
    return tables;
  }
  const everything = async () => Object.fromEntries(await Promise.all(TABLES.map(async (table) => [table, await rows(table)] as const)));
  const OTHER = { 1: 'pulldown', 2: 'new', 3: 'legPress', 4: 'bench' };
  const OTHER_MORE: ImportMore = { own: new Map([[2, { name: 'Yours', kind: 'cable', muscles: ['lats'] }]]), home: new Set([4]) };
  const importOther = () => run(OTHER, 'UTC', OTHER_MORE);
  const log = (workoutId: string, exerciseId: string, machineId: string | null = null) => store.logSet({
    workoutId, exerciseId, machineId, weight: 50, unit: 'lb', reps: 5, seconds: null, suggestedReps: null,
  });
  const workoutAt = (gymId: string) => store.put('workouts', { id: 'w1', gym_id: gymId, date: '2026-04-01', started_at: 6000 });

  it('knows whether there is an import, how much, and what was changed since', async () => {
    expect(await readImported(target)).toBeNull();
    await importAll();
    expect(await readImported(target)).toEqual({ workouts: 2, sets: 6, bodyWeights: 1, changed: 0, losesChanges: false, isSent: false });
    await store.put('sets', { id: 'fn-set-20', reps: 3 });
    expect(await readImported(target)).toEqual({ workouts: 2, sets: 6, bodyWeights: 1, changed: 1, losesChanges: false, isSent: false });
    await removeFitnotes(target);
    expect(await readImported(target)).toBeNull();
  });

  it.each<[string, () => Promise<unknown>, boolean]>([
    ['a name', () => store.put('machines', { id: 'fn-m-1', name: 'Red' }), true],
    ['a gym', () => store.put('machine_gyms', { machine_id: 'fn-m-1', gym_id: 'gymA' }), true],
    ['a machine of its own on an own exercise', () => store.put('machines', { id: 'mine', exercise_id: 'fn-ex-2', name: 'Mine' }), true],
    ['a machine on another exercise', () => store.put('machines', { id: 'mine', exercise_id: 'legPress', name: 'Mine' }), false],
    ['a name of an own exercise', () => store.put('exercises', { id: 'fn-ex-2', name: 'Changed' }), true],
    ['an own exercise put on the list of a gym', () => store.addAt('fn-ex-2', 'gymA'), true],
    ['a name of an own exercise, and a set', async () => {
      await store.put('exercises', { id: 'fn-ex-2', name: 'Changed' });
      await workoutAt('gymA');
      await log('w1', 'fn-ex-2');
    }, false],
    ['a name, and then a deletion', async () => {
      await store.put('machines', { id: 'fn-m-1', name: 'Red' });
      await store.remove('machines', 'fn-m-1');
    }, false],
    ['a name and a set', async () => {
      await store.put('machines', { id: 'fn-m-1', name: 'Red' });
      await workoutAt('gymA');
      await log('w1', 'legPress', 'fn-m-1');
    }, false],
  ])('knows whether something is lost that the owner gave: %s', async (_, change, loses) => {
    await importAll();
    await change();
    expect(await readImported(target)).toMatchObject({ losesChanges: loses });
  });

  it('takes back all that the import wrote, and leaves no trace', async () => {
    const before = await everything();
    await importAll();
    expect(await everything()).not.toEqual(before);
    await removeFitnotes(target);
    expect(await everything()).toEqual(before);
  });

  it('removing and importing again gives the same as importing once', async () => {
    await importAll();
    const once = await everything();
    for (let i = 0; i < 2; i++) {
      await removeFitnotes(target);
      expect(await importAll()).toEqual({ ...NOTHING, workouts: 2, sets: 6, bodyWeights: 1, leftOut: new Map([[4, 2]]) });
      expect(await everything()).toEqual(once);
    }
    expect(once).toEqual(await firstImport(CHOICES, MORE));
  });

  it.each<[string, () => Promise<unknown>]>([
    ['nothing', async () => {}],
    ['an empty weight', async () => {
      await store.put('machines', { id: 'fn-m-1', empty_weight: 50, empty_unit: 'lb' });
      for (const id of ['fn-set-10', 'fn-set-11']) await store.put('sets', { id, weight: 94 });
    }],
    ['a note about an empty weight', () => store.put('settings', { id: 'includes-empty|fn-set-10', value: '44' })],
    ['corrected sets', async () => {
      await store.put('sets', { id: 'fn-set-20', reps: 3 });
      await store.remove('sets', 'fn-set-10');
      }],
    ['a deleted day', () => store.remove('workouts', 'fn-w-2026-03-04')],
    ['a machine put in a gym', () => store.put('machine_gyms', { machine_id: 'fn-m-1', gym_id: 'gymA' })],
    ['a deleted machine', () => store.remove('machines', 'fn-m-1')],
    ['an own exercise that got another name', () => store.put('exercises', { id: 'fn-ex-2', name: 'Changed', note: 'Slow' })],
    ['an own exercise that was deleted, and one put on the list of a gym', async () => {
      await store.addAt('fn-ex-2', 'gymA');
      await store.remove('exercises', 'fn-ex-2');
    }],
    ['one taken off the list of Home', () => store.hideAt('bench', null, 'home')],
  ])('after %s, removing and importing with other answers is like a first import', async (_, change) => {
    await importAll();
    await change();
    await removeFitnotes(target);
    await importOther();
    expect(await everything()).toEqual(await firstImport(OTHER, OTHER_MORE));
  });

  it('removes machines that were joined, and parts one that was added by hand', async () => {
    await sourceExercise(5, 'Red Press');
    await sourceSet(50, { exercise_id: 5 });
    await run({ ...CHOICES, 5: 'legPress' }, 'UTC', MORE);
    await store.put('machines', { id: 'mine', exercise_id: 'legPress', name: 'Mine' });
    await store.mergeMachines('fn-m-1', 'fn-m-5');
    await store.mergeMachines('mine', 'fn-m-5');
    await removeFitnotes(target);
    expect(await rows('machines')).toMatchObject([{ id: 'mine', name: 'Mine', merged_into: null, deleted: 0 }]);
    await run({ ...CHOICES, 5: 'legPress' }, 'UTC', MORE);
    expect((await store.machineNames()).get('mine')?.id).toBe('mine');
  });

  it('keeps the machine that one with own sets was joined with', async () => {
    await importAll();
    await workoutAt('gymA');
    await store.put('machines', { id: 'mine', exercise_id: 'legPress', name: 'Mine' });
    const own = await log('w1', 'legPress', 'mine');
    await store.mergeMachines('mine', 'fn-m-1');
    await removeFitnotes(target);
    expect(await rows('sets')).toMatchObject([{ id: own }]);
    expect((await store.history({ exerciseId: 'legPress', machineId: 'fn-m-1' }, 'lb')).map(({ sets }) => sets.length)).toEqual([1]);
    await importAll();
    expect((await store.history({ exerciseId: 'legPress', machineId: 'fn-m-1' }, 'lb')).map(({ sets }) => sets.length)).toEqual([1, 1, 1]);
  });

  it('removing the import keeps what was logged since', async () => {
    await importAll();
    await store.put('gyms', { id: 'gymA', name: 'Gym A' });
    await workoutAt('gymA');
    // The last one goes into an old workout.
    const own = [await log('w1', 'legPress', 'fn-m-1'), await log('w1', 'fn-ex-2'), await log('fn-w-2026-03-02', 'bench')];
    await store.put('body_weights', { id: 'mine', date: '2026-04-01', value: 160, unit: 'lb' });
    const before = await Promise.all(own.map((id) => row('sets', id)));
    await removeFitnotes(target);
    expect(await Promise.all(own.map((id) => row('sets', id)))).toEqual(before);
    const now = await live();
    expect(now.sets.map(({ id }) => id).sort()).toEqual([...own].sort());
    expect(now.workouts.map(({ id }) => id)).toEqual(['fn-w-2026-03-02', 'w1']);
    expect(now.body_weights.map(({ id }) => id)).toEqual(['mine']);
    // What those sets are on.
    expect(now.machines).toMatchObject([{ id: 'fn-m-1' }]);
    expect(now.exercises.map(({ id }) => id)).toContain('fn-ex-2');
    expect(now.exercise_gyms.map(({ id }) => id)).toEqual(expect.arrayContaining(['eg|legPress|gymA', 'eg|fn-ex-2|gymA']));
    expect((await store.history({ exerciseId: 'legPress', machineId: 'fn-m-1' }, 'lb')).map(({ sets }) => sets.length)).toEqual([1]);
    expect(await readImported(target)).toBeNull();
  });

  it('gives an own exercise that stayed for its sets the new answer', async () => {
    await importAll();
    await workoutAt('gymA');
    const own = await log('w1', 'fn-ex-2');
    await store.put('exercises', { id: 'fn-ex-2', name: 'Renamed' });
    await removeFitnotes(target);
    await importOther();
    expect(await row('exercises', 'fn-ex-2')).toMatchObject({ name: 'Yours', kind: 'cable', primary_muscles: '["lats"]', everywhere: 0, plates: 0 });
    // It is on a machine now, where its sets would not be seen without one.
    expect(await row('sets', own)).toMatchObject({ machine_id: 'fn-m-2', weight: 50, reps: 5 });
    expect((await store.history({ exerciseId: 'fn-ex-2', machineId: 'fn-m-2' }, 'lb')).map(({ sets }) => sets.length)).toEqual([1, 1, 1]);
  });

  it('leaves an own exercise as it is while its imported sets are there', async () => {
    await importAll();
    await store.put('exercises', { id: 'fn-ex-2', name: 'Renamed' });
    await sourceSet(22, { exercise_id: 2 });
    await importAll();
    expect(await row('exercises', 'fn-ex-2')).toMatchObject({ name: 'Renamed' });
  });

  it('keeps on the list of Home what was there before, and what was done there since', async () => {
    await store.addAt('bench', 'home');
    await importAll();
    await removeFitnotes(target);
    expect([...(await store.listAt('home')).added]).toEqual(['bench']);

    await store.remove('exercise_gyms', 'eg|bench|home');
    await workoutAt('home');
    await run({ 1: 'legPress', 2: 'pulldown', 3: 'new', 4: 'skip' }, 'UTC', { home: new Set([3]) });
    await log('w1', 'fn-ex-3');
    await removeFitnotes(target);
    expect([...(await store.listAt('home')).added]).toEqual(['fn-ex-3']);
  });

  it('refuses once something of it was sent, and says so before', async () => {
    await importAll();
    const refuses = async () => {
      const before = await everything();
      expect(await readImported(target)).toMatchObject({ isSent: true });
      await expect(removeFitnotes(target)).rejects.toThrow('online backup');
      expect(await everything()).toEqual(before);
    };
    await target.run("UPDATE sets SET dirty = 0 WHERE id = 'fn-set-10'");
    await refuses();
    // It can have been sent although the answer never came.
    await target.run('UPDATE sets SET dirty = 1');
    await target.run("INSERT INTO local (key, value) VALUES ('waiting_since', '1')");
    await refuses();
  });

  it('removes all of it or nothing', async () => {
    await importAll();
    const before = await everything();
    const failing = watchDb(target, ({ call, sql }) => {
      if (call === 'run' && sql.includes('body_weights')) throw new Error('disk full');
    });
    await expect(removeFitnotes(failing)).rejects.toThrow('disk full');
    expect(await everything()).toEqual(before);
  });
});
