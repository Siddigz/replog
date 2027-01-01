// Reads a backup of the FitNotes app, copies its workouts and body weights into the database, and takes them back. What
// `workoutCsv` reads of other apps is copied and taken back in the same way.
import { isLocalDate, toLocal } from '../core/dates';
import { canHaveHelp } from '../core/help';
import { HOME } from '../core/home';
import { likeness, words } from '../core/likeness';
import { repLogName } from '../core/names';
import type { Candidate } from '../core/next';
import type { Kind, LocalDate, Measure, Muscle, Unit } from '../core/types';
import { convert, roundToStep } from '../core/units';
import { insertRows } from './bulk';
import type { Db } from './db';
import { machineGroups } from './machines';
import { BEFORE_IMPORT, FIRST_BY_HAND, FIRST_PLACED, IS_PLACED, IS_SYNCED, PLACED_OVER, createStore, usesMachines } from './store';
import { NOT_KNOWN, checkRows } from './transfer';
import { MAX_TEXT, columnsOf, pairId } from './values';

/** The file is not one of another app that is known, or is a damaged one. The message says which, for the owner. */
export class NotFitnotesError extends Error {}

/** What an exercise was to become cannot be used. The message is for the owner. */
export class ChoiceError extends Error {}

/** What RepLog has no place for: the sets without reps, or without a time for a hold, and the distances of the others. */
export interface NotKept { sets: number; distances: number }

/** Those besides FitNotes. */
export type OtherApp = 'strong' | 'hevy';

export interface FitnotesData {
  /** Missing for FitNotes. */
  from?: OtherApp;
  /** The file does not say whether its weights are in pounds. They are given as if they were. */
  asksUnit?: true;
  /** Columns that are not known. */
  notRead?: string[];
  /** Only those with sets. `home` is set for one whose category has "home" in its name, and `notKept` when something is lost. */
  exercises: { id: number; name: string; measure: Measure; sets: number; home?: true; notKept?: NotKept }[];
  /** One with neither reps nor seconds cannot be kept. With `weightKg`, that is what is saved. `start` is for `checkClock`. */
  sets: { id: number; exerciseId: number; date: LocalDate; weightLb: number; weightKg?: number; reps: number | null; seconds: number | null; start?: { time: string; number: number } }[];
  bodyWeights: { id: number; date: LocalDate; time: string; value: number; unit: Unit }[];
}
/** `leftOut` is set for one that is better not imported. */
export interface Match { fitnotesId: number; name: string; exerciseId: string | null; sure: boolean; leftOut?: true }

const TIMED_TYPE = 1;                            // FitNotes' exercise_type_id for a hold
const UNITS: Record<string, Unit> = { lbs: 'lb', kgs: 'kg' };

/** A row has a value that cannot be right. The message says which. */
export class BadRow extends Error {}

export function check(good: boolean, what: string): void {
  if (!good) throw new BadRow(what);
}

function number(value: unknown, what: string): number {
  check(Number.isFinite(value), what);
  return value as number;
}

function notNegative(value: unknown, what: string): number {
  check(number(value, what) >= 0, what);
  return value as number;
}

function count(value: unknown, what: string): number {
  check(Number.isSafeInteger(value), what);
  return notNegative(value, what);
}

function day(value: unknown): LocalDate {
  // Moments are counted from the start of 1970, which comes at different times around the world.
  check(isLocalDate(value) && value > '1970-01-01', 'date');
  return value as LocalDate;
}

function timeOfDay(value: unknown): string {
  check(typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value), 'time');
  return value as string;
}

type Raw = Record<string, unknown>;

/** Reads every row, to tell how many are bad. A row of a text file has its number in `row`. */
export function reader() {
  const bad: { what: string; date: string; row?: unknown }[] = [];
  return {
    read: <T>(rows: Raw[], one: (row: Raw) => T): T[] => rows.flatMap((row) => {
      try {
        return [one(row)];
      } catch (error) {
        if (!(error instanceof BadRow)) throw error;
        bad.push({ what: error.message, date: isLocalDate(row.date) ? row.date : '', row: row.row });
        return [];
      }
    }),
    refuse(why = 'This file is damaged'): void {
      if (bad.length === 0) return;
      if (bad[0].row !== undefined) {
        const [{ what, row }] = bad;
        throw new NotFitnotesError(`${why}: ${bad.length === 1 ? `row ${row} has a bad ${what}` : `${bad.length} rows are bad, the first is row ${row}, with a bad ${what}`}.`);
      }
      // Those without a date last.
      const [{ what, date }] = [...bad].sort((a, b) => Number(!a.date) - Number(!b.date) || (a.date < b.date ? -1 : 1));
      throw new NotFitnotesError(`${why}: ${bad.length === 1
        ? `1 row has a bad ${what}${date && `, on ${date}`}`
        : `${bad.length} rows are bad, the first${date && ` on ${date}`} with a bad ${what}`}.`);
    },
  };
}

async function query(source: Db, sql: string): Promise<Raw[]> {
  try {
    return await source.all<Raw>(sql);
  } catch (error) {
    const isOther = /no such (table|column)/.test(String(error));
    throw new NotFitnotesError(isOther ? NOT_KNOWN : 'This file is damaged and cannot be read.');
  }
}

/** The exercises whose category has "home" in its name. A backup without categories has none. */
async function doneAtHome(source: Db): Promise<Set<unknown>> {
  try {
    const rows = await source.all<{ id: unknown }>(
      "SELECT e._id AS id FROM exercise e JOIN Category c ON c._id = e.category_id WHERE c.name LIKE '%home%'");
    return new Set(rows.map(({ id }) => id));
  } catch {
    return new Set();
  }
}

export async function readFitnotes(source: Db): Promise<FitnotesData> {
  const [found] = await query(source, 'PRAGMA quick_check(1)');
  if (found?.quick_check !== 'ok') throw new NotFitnotesError('This file is damaged and cannot be read.');
  // Left joins, so that a row pointing nowhere is refused instead of silently left out.
  const [{ distances }] = await query(source, "SELECT COUNT(*) AS distances FROM pragma_table_info('training_log') WHERE name = 'distance'");
  const logged = await query(source,
    `SELECT t._id AS id, t.exercise_id AS exerciseId, t.date AS date, t.metric_weight AS kg, t.reps AS reps,
       t.duration_seconds AS seconds, ${distances ? 't.distance' : 'NULL'} AS distance, e.name AS name, e.exercise_type_id AS type
     FROM training_log t LEFT JOIN exercise e ON e._id = t.exercise_id
     ORDER BY t._id`);
  const weighed = await query(source,
    `SELECT r._id AS id, m._id AS measurement, r.date AS date, r.time AS time, r.value AS value, u.short_name AS unit
     FROM MeasurementRecord r
     LEFT JOIN Measurement m ON m._id = r.measurement_id
     LEFT JOIN MeasurementUnit u ON u._id = m.unit_id
     WHERE m._id IS NULL OR m.name = 'Bodyweight'
     ORDER BY r._id`);

  const home = await doneAtHome(source);

  const exercises = new Map<number, FitnotesData['exercises'][number]>();
  const { read, refuse } = reader();
  const sets = read(logged, (row) => {
    const exerciseId = number(row.exerciseId, 'exercise id');
    check(typeof row.name === 'string', 'exercise name');
    const timed = row.type === TIMED_TYPE;
    const exercise = exercises.get(exerciseId)
      ?? { id: exerciseId, name: row.name as string, measure: timed ? 'time' : 'reps', sets: 0, ...(home.has(exerciseId) && { home: true }) };
    const hasDistance = !timed && Number(row.distance) > 0;
    // Not a set of 0 reps, which would be one that failed.
    const isWithoutReps = !timed && !row.reps && (hasDistance || Number(row.seconds) > 0);
    const set = {
      id: number(row.id, 'set id'),
      exerciseId,
      date: day(row.date),
      weightLb: roundToStep(convert(notNegative(row.kg ?? 0, 'weight'), 'kg', 'lb'), 0.5),
      reps: timed || isWithoutReps ? null : count(row.reps, 'rep count'),
      seconds: timed ? count(row.seconds, 'duration') : null,
    };
    exercise.sets++;
    if (isWithoutReps || hasDistance) {
      const { sets: before, distances: others } = exercise.notKept ?? { sets: 0, distances: 0 };
      exercise.notKept = isWithoutReps ? { sets: before + 1, distances: others } : { sets: before, distances: others + 1 };
    }
    exercises.set(exerciseId, exercise);
    return set;
  });

  const bodyWeights = read(weighed, (row) => {
    check(row.measurement !== null, 'measurement');
    check(Object.hasOwn(UNITS, String(row.unit)), 'body weight unit');
    check(number(row.value, 'body weight') > 0, 'body weight');
    return {
      id: number(row.id, 'body weight id'),
      date: day(row.date),
      time: timeOfDay(row.time),
      value: row.value as number,
      unit: UNITS[String(row.unit)],
    };
  });
  refuse();

  return { exercises: [...exercises.values()].sort((a, b) => a.id - b.id), sets, bodyWeights };
}

/**
 * Names that the words alone get wrong, each with the exercise it is. The first one that is measured the same way counts,
 * and without any the words do. The owner still sees each of them before anything is saved.
 */
const HINTS: { name: string; ids: string[]; unsure?: true; leftOut?: true }[] = [
  // The machine is far more usual than the barbell.
  { name: 'Hip Thrust', ids: ['Machine_Hip_Thrust'] },
  // The one with a weight stack. In the library, the plain name is the bench.
  { name: 'Back Extension', ids: ['Machine_Back_Extension'] },
  { name: 'Front Pulldown', ids: ['Wide-Grip_Lat_Pulldown'] },
  // For the forearms, but it does not say how.
  { name: 'Squeeze', ids: ['Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench', 'Plate_Pinch'], unsure: true },
  { name: 'Forearm Pull-ups', ids: [], leftOut: true },
  // Names that FitNotes brings, where the words alone lead to another exercise.
  { name: 'Seated Dumbbell Press', ids: ['Dumbbell_Shoulder_Press'], unsure: true },
  { name: 'Standing Dumbbell Press', ids: ['Dumbbell_Shoulder_Press'], unsure: true },
  { name: 'One-Arm Standing Dumbbell Press', ids: ['Dumbbell_Shoulder_Press'], unsure: true },
  { name: 'Smith Machine Overhead Press', ids: ['Smith_Machine_Overhead_Shoulder_Press'], unsure: true },
  { name: 'Rear Delt Machine Fly', ids: ['Reverse_Machine_Flyes'], unsure: true },
  { name: 'Seated Machine Fly', ids: ['Butterfly'], unsure: true },
  { name: 'Decline Barbell Bench Press', ids: ['Decline_Barbell_Bench_Press'], unsure: true },
  { name: 'Incline Dumbbell Bench Press', ids: ['Incline_Dumbbell_Press'], unsure: true },
  { name: 'EZ-Bar Skullcrusher', ids: ['EZ-Bar_Skullcrusher'], unsure: true },
  { name: 'Lying Triceps Extension', ids: ['EZ-Bar_Skullcrusher'], unsure: true },
  { name: 'Dumbbell Concentration Curl', ids: ['Concentration_Curls'], unsure: true },
  { name: 'Dumbbell Hammer Curl', ids: ['Hammer_Curls'], unsure: true },
  { name: 'EZ-Bar Preacher Curl', ids: ['Preacher_Curl'], unsure: true },
  { name: 'Seated Machine Curl', ids: ['Machine_Bicep_Curl'], unsure: true },
  { name: 'Barbell Front Squat', ids: ['Front_Barbell_Squat'], unsure: true },
  { name: 'Neutral Chin Up', ids: ['V-Bar_Pullup'], unsure: true },
];
/** The same for the names that Strong and Hevy bring, besides the unsure ones above. */
const OTHER_HINTS: typeof HINTS = [
  { name: 'Hip Abduction (Machine)', ids: ['Thigh_Abductor'], unsure: true },
  { name: 'Hip Adduction (Machine)', ids: ['Thigh_Adductor'], unsure: true },
  { name: 'Calf Press (Machine)', ids: ['Calf_Press_On_The_Leg_Press_Machine'], unsure: true },
  { name: 'Calf Extension (Machine)', ids: ['Calf_Press_On_The_Leg_Press_Machine'], unsure: true },
  { name: 'Chest Fly (Machine)', ids: ['Butterfly'], unsure: true },
  { name: 'Rear Delt Reverse Fly (Machine)', ids: ['Reverse_Machine_Flyes'], unsure: true },
  { name: 'Reverse Fly (Machine)', ids: ['Reverse_Machine_Flyes'], unsure: true },
  { name: 'Overhead Press (Dumbbell)', ids: ['Dumbbell_Shoulder_Press'], unsure: true },
  { name: 'Preacher Curl (Barbell)', ids: ['Preacher_Curl'], unsure: true },
  { name: 'Reverse Curl (Barbell)', ids: ['Reverse_Barbell_Curl'], unsure: true },
  { name: 'Triceps Pushdown (Cable - Straight Bar)', ids: ['Triceps_Pushdown'], unsure: true },
  { name: 'Triceps Dip (Assisted)', ids: ['Dips_-_Triceps_Version'], unsure: true },
];

/** An exercise of the library. Without a `measure` it can stand for any. */
type Named = Pick<Candidate, 'id' | 'name' | 'common'> & { measure?: Measure };

/** Whether the name says that a machine or a band helps. The weight in FitNotes is then that of the help. */
export const isAssisted = (name: string): boolean => /\bassist(ed)?\b/i.test(name);

/**
 * RepLog's names go first, so that renaming an exercise changes no match of theirs. Then a name that the owner gave one
 * counts. One that was added for another exercise of the same file does not, or each import would change the other matches.
 */
export function matchExercises(data: FitnotesData, library: Named[]): Match[] {
  const addedFor = new Map(data.exercises.map(({ id }) => [`fn-ex-${idStart(data)}${id}`, id]));
  const hints = data.from ? [...OTHER_HINTS, ...HINTS.filter(({ unsure }) => unsure)] : HINTS;
  const all = [...library]
    .sort((a, b) => a.common - b.common)
    .map(({ id, name, measure }) => ({ id, measure, words: words(repLogName(id) ?? name), now: words(name) }));
  return data.exercises.map(({ id, name, measure, notKept }) => {
    const own = words(name);
    const named = all.filter((one) => (one.measure === undefined || one.measure === measure) && (addedFor.get(one.id) ?? id) === id);
    const exactly = (key: 'words' | 'now') => named.find((one) => likeness(own, one[key]) === 1);
    const renamed = exactly('words') ? undefined : exactly('now');
    if (renamed) return { fitnotesId: id, name, exerciseId: renamed.id, sure: !notKept && !isAssisted(name) };
    const hint = hints.find((one) => likeness(own, words(one.name)) === 1);
    if (hint?.leftOut) return { fitnotesId: id, name, exerciseId: null, sure: true, leftOut: true };
    const known = hint?.ids.find((exerciseId) => named.some((one) => one.id === exerciseId));
    if (known !== undefined) return { fitnotesId: id, name, exerciseId: known, sure: !hint!.unsure && !notKept && !isAssisted(name) };
    let best = { exerciseId: null as string | null, score: 0 };
    for (const candidate of named) {
      const score = likeness(own, candidate.words);
      if (score >= 0.5 && score > best.score) best = { exerciseId: candidate.id, score };
    }
    return { fitnotesId: id, name, exerciseId: best.exerciseId, sure: best.score === 1 && !notKept && !isAssisted(name) };
  });
}

/** The moment a clock in the time zone shows the given day and time. */
function moment(date: LocalDate, time: string, timeZone: string): number {
  const [year, month, dayOfMonth] = date.split('-').map(Number);
  const [hour, minute, second = 0] = time.split(':').map(Number);
  const wall = Date.UTC(year, month - 1, dayOfMonth, hour, minute, second);
  // How far ahead of UTC the zone's clocks are at a moment.
  const offset = (at: number): number => {
    const local = toLocal(at, timeZone);
    const [y, m, d] = local.date.split('-').map(Number);
    return Date.UTC(y, m - 1, d, 0, local.minute) - Math.floor(at / 60_000) * 60_000;
  };
  // The clocks change at most once between a day before and a day after.
  const before = wall - offset(wall - 86_400_000);
  const after = wall - offset(wall + 86_400_000);
  const shown = [before, after].filter((at) => at + offset(at) === wall);
  // A time that comes twice means the first; one that is skipped is moved forward.
  return shown.length > 0 ? Math.min(...shown) : before;
}

/** Text as a column can hold it: without halves of emoji, also where it is cut. */
const fitting = (text: string): string => text.toWellFormed().slice(0, MAX_TEXT).replace(/[\ud800-\udbff]$/, '');

// An import is told from the rest by its rows: they have ids of their own, which start with
// "fn-" for every app, and are dated 0. What the owner changed has a real time. A row on the list of Home has the id that
// any phone gives it, so it is told by the imported sets of its exercise.

/** FitNotes has numbers as ids, so the names of the others keep theirs apart. */
const idStart = ({ from }: Pick<FitnotesData, 'from'>): string => (from ? `${from}-` : '');

/** What to call a new exercise and what it is. */
export interface OwnExercise { name: string; kind: Kind; muscles: Muscle[] }

export interface ImportMore {
  /** For those that become a new exercise. Without it, one keeps its name and has no kind and no muscles. */
  own?: Map<number, OwnExercise>;
  /**
   * Those only done at home, also of the ones that are left out now. What they become goes on the list of Home, and is kept
   * away from the gyms unless something done at a gym becomes the same, now or in an earlier import.
   */
  home?: Set<number>;
  /** Those done at home and at a gym, as `home`. What they become goes on the list of Home, and stays at the gyms. */
  both?: Set<number>;
  /** Those of `home` and `both` that the owner said. With its first sets, one goes over an earlier "not at Home" too. */
  homeSaid?: Set<number>;
  /**
   * The ids of the gyms, or Home, that the owner said each machine is at. Those that are only at Home are in `home` too. It
   * counts when the machine gets its first sets.
   */
  at?: Map<number, string[]>;
  /** Gets how much is done, up to 1. */
  onShare?(share: number): void;
}

export interface Imported { workouts: number; sets: number; bodyWeights: number }

/** What was added. The other numbers are of sets, and with the added ones they are all sets of the file. */
export interface ImportResult extends Imported {
  /** By the exercise in FitNotes, also those that cannot be kept. */
  leftOut: Map<number, number>;
  there: number;
  /** On a day that the owner deleted here. */
  onDeletedDay: number;
  /** There, but changed or deleted since, or on another exercise than now chosen. */
  differing: number;
}

/** Whether there is anything to save of a set. */
const isKept = ({ reps, seconds }: FitnotesData['sets'][number]): boolean => reps !== null || seconds !== null;

type NewRow = Record<string, string | number | null> & { id: string };

const PART = 500;

export async function importFitnotes(
  target: Db, data: FitnotesData, choices: Map<number, string | 'new' | 'skip'>, timeZone: string,
  { own, home, both, homeSaid, at, onShare }: ImportMore = {},
): Promise<ImportResult> {
  const app = idStart(data);
  return target.transaction(async (tx) => {
    // A clock at 0 makes any later edit of an imported row newer than the import. Every id is given.
    const store = createStore(tx, {
      now: () => 0,
      newId: () => { throw new Error('An imported row has no id'); },
    });
    /** The rows whose id starts like this, with whether each was deleted. */
    const held = async (table: string, start: string): Promise<Map<string, boolean>> => new Map(
      (await tx.all<{ id: string; deleted: number }>(`SELECT id, deleted FROM "${table}" WHERE id GLOB ?`, [`${start}*`]))
        .map(({ id, deleted }) => [id, deleted === 1]));
    interface Held { id: string; workout_id: string; exercise_id: string; machine_id: string | null; position: number; weight: number; unit: Unit | null; reps: number | null; seconds: number | null; deleted: number }
    const oldSets = await tx.all<Held>(
      `SELECT id, workout_id, exercise_id, machine_id, position, weight, unit, reps, seconds, deleted FROM sets
       WHERE id GLOB 'fn-set-*' OR workout_id GLOB 'fn-w-*'`);
    const isImported = ({ id }: Held): boolean => id.startsWith('fn-set-');

    const names = new Map<number, string>();
    const measures = new Map<number, Measure>();
    const assisted = new Set<number>();
    for (const { id, name, measure } of data.exercises) {
      names.set(id, fitting(name));
      measures.set(id, measure);
      const choice = choices.get(id);
      if (choice === undefined) throw new ChoiceError(`No choice for "${name}".`);
      if (choice === 'skip' || choice === 'new') continue;
      if (isAssisted(name) && canHaveHelp(choice)) assisted.add(id);
      if (!await store.get('exercises', choice)) throw new ChoiceError(`No exercise ${choice}, chosen for "${name}". Choose another.`);
    }

    const exercises = await held('exercises', 'fn-ex-');
    const exerciseOf = new Map(data.sets.map((set) => [`fn-set-${app}${set.id}`, set.exerciseId]));
    // Another exercise of the file can have become the one that was added for this, and stayed when this was taken back.
    const answered = new Set(oldSets.filter(isImported)
      .filter(({ id, exercise_id: on }) => on === `fn-ex-${app}${exerciseOf.get(id) ?? on.slice(`fn-ex-${app}`.length)}`)
      .map(({ exercise_id: on }) => on));
    /** The exercise a set goes to, adding it if it is a new one. */
    async function exerciseFor(fitnotesId: number): Promise<string> {
      const choice = choices.get(fitnotesId)!;
      if (choice !== 'new') return choice;
      const id = `fn-ex-${app}${fitnotesId}`;
      // One that stayed for its own sets when an import was taken back gets the new answer.
      if (!answered.has(id)) {
        const { name, kind, muscles } = own?.get(fitnotesId) ?? { name: names.get(fitnotesId)!, kind: 'other' as const, muscles: [] };
        await store.put('exercises', {
          id, name: fitting(name), measure: measures.get(fitnotesId)!, kind, primary_muscles: JSON.stringify(muscles),
          everywhere: usesMachines(kind) ? 0 : 1, plates: kind === 'barbell' ? 1 : 0, custom: 1,
        });
        answered.add(id);
        // Its sets would not be seen without a machine.
        if (exercises.has(id) && usesMachines(kind)) {
          await tx.run(
            'UPDATE sets SET machine_id = ?, updated_at = updated_at + 1, dirty = 1 WHERE exercise_id = ? AND machine_id IS NULL',
            [await machineFor(fitnotesId, id), id]);
        }
      } else if (exercises.get(id) !== false) {
        throw new ChoiceError(`The exercise added for "${names.get(fitnotesId)}" was deleted. Choose another for it.`);
      }
      exercises.set(id, false);
      return id;
    }

    const machines = new Map<number, string | null>();     // those made or brought back already
    /** The machine a set goes to. People name machines in such an app, so each exercise there has its own. */
    async function machineFor(fitnotesId: number, exerciseId: string): Promise<string | null> {
      const ready = machines.get(fitnotesId);
      if (ready !== undefined) return ready;
      // The kind as it is now: the owner may have changed that of an exercise added earlier.
      const { kind } = (await store.get<{ kind: Kind }>('exercises', exerciseId))!;
      if (!usesMachines(kind)) {
        machines.set(fitnotesId, null);
        return null;
      }

      const groups = await machineGroups(tx);
      let machineId = `fn-m-${app}${fitnotesId}`;
      const isFree = (): boolean => !groups.has(machineId);
      // Matched to another exercise earlier, or moved to one. That machine keeps its sets, and another is used.
      while (!isFree() && groups.get(machineId)!.end.exercise_id !== exerciseId) machineId += `|${exerciseId}`;
      machines.set(fitnotesId, machineId);

      if (isFree()) {
        await store.put('machines', { id: machineId, exercise_id: exerciseId, model: names.get(fitnotesId)! });
      } else {
        // The sets would not be seen on a deleted machine, or on one merged into a deleted one. The time is
        // just newer than the deletion's, so that syncing cannot bring the deletion back.
        await tx.run(
          'UPDATE machines SET deleted = 0, updated_at = updated_at + 1, dirty = 1 WHERE id IN (?, ?) AND deleted = 1',
          [machineId, groups.get(machineId)!.end.id]);
      }
      return machineId;
    }

    const days = new Map<LocalDate, FitnotesData['sets']>();
    for (const set of data.from ? data.sets : [...data.sets].sort((a, b) => a.id - b.id)) {
      const sameDay = days.get(set.date);
      if (sameDay) sameDay.push(set);
      else days.set(set.date, [set]);
    }

    const heldWorkouts = await held('workouts', 'fn-w-');
    const heldSets = new Map(oldSets.filter(isImported).map((set) => [set.id, set]));
    // Sets reordered or added by hand since an earlier import may hold the place of a new one.
    const taken = new Map<string, Set<number>>();
    for (const { workout_id: id, position } of oldSets) taken.set(id, (taken.get(id) ?? new Set()).add(position));
    const weightOf = ({ exerciseId, weightLb, weightKg = weightLb }: FitnotesData['sets'][number]): number => (assisted.has(exerciseId) && weightKg > 0 ? -weightKg : weightKg);
    const unitOf = ({ weightKg }: FitnotesData['sets'][number]): Unit => (weightKg === undefined ? 'lb' : 'kg');
    const isSame = (old: Held, set: FitnotesData['sets'][number]): boolean => {
      const choice = choices.get(set.exerciseId)!;
      return old.deleted === 0 && old.exercise_id === (choice === 'new' ? `fn-ex-${app}${set.exerciseId}` : choice)
        && old.weight === weightOf(set) && (!data.from || old.unit === unitOf(set)) && old.reps === set.reps && old.seconds === set.seconds;
    };

    const counts = { leftOut: new Map<number, number>(), there: 0, onDeletedDay: 0, differing: 0 };
    const rows = { workouts: [] as NewRow[], sets: [] as NewRow[], body_weights: [] as NewRow[] };
    for (const [date, sets] of days) {
      const workoutId = `fn-w-${app}${date}`;
      const places = taken.get(workoutId) ?? new Set<number>();
      let noon: number | undefined;
      let position = -1;
      for (const set of sets) {
        const id = `fn-set-${app}${set.id}`;
        const present = heldSets.get(id);
        // A set already there keeps its place; one added by a later backup goes after it.
        position = present ? present.position : position + 1;
        if (!present && (choices.get(set.exerciseId) === 'skip' || !isKept(set))) {
          counts.leftOut.set(set.exerciseId, (counts.leftOut.get(set.exerciseId) ?? 0) + 1);
          continue;
        }
        // Sets added to a deleted day would never be seen.
        if (heldWorkouts.get(workoutId)) {
          counts.onDeletedDay++;
          continue;
        }
        if (present) {
          counts[isSame(present, set) ? 'there' : 'differing']++;
          continue;
        }

        const exerciseId = await exerciseFor(set.exerciseId);
        if (places.has(position)) position = Math.max(...places) + 1;
        places.add(position);
        if (noon === undefined) {
          noon = moment(date, '12:00', timeZone);
          // A workout already there keeps its ended_at, so a set added later can be logged just after it.
          if (!heldWorkouts.has(workoutId)) {
            rows.workouts.push({
              id: workoutId, gym_id: null, date, started_at: noon, ended_at: noon + sets.length - 1, focus: null,
            });
          }
        }
        rows.sets.push({
          id, workout_id: workoutId, exercise_id: exerciseId, machine_id: await machineFor(set.exerciseId, exerciseId),
          position, weight: weightOf(set), unit: unitOf(set), reps: set.reps, seconds: set.seconds,
          suggested_reps: null, logged_at: noon + position,
        });
      }
    }

    const heldWeights = await held('body_weights', 'fn-bw-');
    // There is one for a day, and the one by hand counts.
    const ownDays = new Set((await tx.all<{ date: LocalDate }>(
      "SELECT date FROM body_weights WHERE id NOT GLOB 'fn-bw-*' AND deleted = 0")).map(({ date }) => date));
    for (const { id, date, time, value, unit } of data.bodyWeights) {
      if (heldWeights.has(`fn-bw-${id}`) || ownDays.has(date)) continue;
      rows.body_weights.push({ id: `fn-bw-${id}`, date, measured_at: moment(date, time, timeZone), value, unit });
    }

    await noteDaysBefore(tx, new Set(rows.sets.map((row) => String(row.exercise_id))));
    const inFile = new Map(data.sets.map((set) => [`fn-set-${app}${set.id}`, set]));
    // Their weights here and in the file tell whether the weight without plates was added to them. Help goes the other way.
    const there = oldSets.flatMap((old) => {
      const set = inFile.get(old.id);
      return set && old.deleted === 0 && !canHaveHelp(old.exercise_id) ? [{ ...old, inFile: convert(set.weightKg ?? set.weightLb, unitOf(set), 'lb') }] : [];
    });
    await raiseAgain(tx, rows.sets as unknown as Placed[], there);

    const all = rows.workouts.length + rows.sets.length + rows.body_weights.length;
    let done = 0;
    for (const [table, own] of Object.entries(rows)) {
      const columns = await columnsOf(tx, table);
      const checked = checkRows(table, own.map((row) => ({ ...row, updated_at: 0, deleted: 0 })), columns)
        .map((row) => ({ ...row, dirty: 1 }));
      const names = [...columns.map(({ name }) => name), 'dirty'];
      for (let start = 0; start < checked.length; start += PART) {
        const part = checked.slice(start, start + PART);
        await insertRows(tx, table, names, part);
        done += part.length;
        onShare?.(done / all);
      }
    }
    const atGym = new Set(rows.sets.filter(({ id }) => !home?.has(inFile.get(id)!.exerciseId)).map((row) => String(row.exercise_id)));
    const had = new Set(oldSets.filter(isImported).map((set) => set.machine_id));
    const hadSets = new Set(oldSets.filter(isImported).map(({ id }) => inFile.get(id)?.exerciseId));
    const placedHome = new Set([...choices].flatMap(([id, choice]) => (
      homeSaid?.has(id) && (home?.has(id) || both?.has(id)) && !hadSets.has(id) && !machines.get(id) ? [choice === 'new' ? `fn-ex-${app}${id}` : choice] : [])));
    for (const [fitnotesId, machineId] of machines) {
      if (machineId === null || had.has(machineId)) continue;
      const choice = choices.get(fitnotesId)!;
      const exerciseId = choice === 'new' ? `fn-ex-${app}${fitnotesId}` : choice;
      for (const gymId of at?.get(fitnotesId) ?? []) {
        await place(tx, 'machine_gyms', { machine_id: machineId, gym_id: gymId });
        if (gymId === HOME.id) placedHome.add(exerciseId);
        else await place(tx, 'exercise_gyms', { exercise_id: exerciseId, gym_id: gymId });
      }
    }
    await listAtHome(tx, data, { home, both }, new Set([...choices].map(([id, choice]) => (choice === 'new' ? `fn-ex-${app}${id}` : choice))), atGym, placedHome);
    if (all === 0) onShare?.(1);
    return { ...counts, workouts: rows.workouts.length, sets: rows.sets.length, bodyWeights: rows.body_weights.length };
  });
}

/**
 * Version 2 named an imported machine as in the file. Each is now called what its exercise is, unless the owner can have
 * changed it since: then it has a real time. One that another was said to be different from keeps its name too, since the
 * other one was given the same.
 */
export async function nameImported(db: Db): Promise<void> {
  await db.run(
    `UPDATE machines SET model = name, name = NULL, updated_at = updated_at + 1, dirty = 1
     WHERE id GLOB 'fn-m-*' AND model IS NULL AND name IS NOT NULL AND updated_at < ${FIRST_BY_HAND}
       AND EXISTS (SELECT 1 FROM exercises e WHERE e.id = machines.exercise_id)
       AND NOT EXISTS (SELECT 1 FROM machines d WHERE substr(d.id, 1, length(machines.id) + 4) = 'dm|' || machines.id || '|')`);
}

// Do next steps back from what workouts passed over. One logged before the import cannot have passed over what that brought.
const MOST_DAYS = 60; // more than it looks back

/** Keeps the days that already have a workout, for each of these exercises that was never done until now. */
async function noteDaysBefore(tx: Db, ids: Set<string>): Promise<void> {
  const done = await tx.all<{ id: string; date: string; byHand: number }>(
    `SELECT DISTINCT s.exercise_id AS id, w.date, s.id NOT GLOB 'fn-set-*' AS byHand
     FROM sets s JOIN workouts w ON w.id = s.workout_id WHERE s.deleted = 0 AND w.deleted = 0`);
  // Not those of an import: what else was in that file did pass this one over, whichever came first.
  const dates = [...new Set(done.filter(({ byHand }) => byHand).map(({ date }) => date))].sort().slice(-MOST_DAYS);
  const known = new Set(done.map(({ id }) => id));
  const added = [...ids].filter((id) => !known.has(id));
  if (dates.length === 0 || added.length === 0) return;
  const [row] = await tx.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [BEFORE_IMPORT]);
  const value = { ...(row && JSON.parse(row.value) as object), ...Object.fromEntries(added.map((id) => [id, dates])) };
  await tx.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [BEFORE_IMPORT, JSON.stringify(value)]);
}

// A machine or an exercise that stays when an import is taken back keeps its weight without plates. The imported sets that
// had it added must get it again, since the app asks only when it is entered. A set does not tell whether it had it, so what
// it weighed is kept, on this phone only, to compare with the file. It is used once.
const RAISED = 'fitnotes_raised';

interface Placed { id: string; exercise_id: string; machine_id: string | null; weight: number; unit: Unit | null; reps: number | null }
/** In pounds: what a set weighed, and the weight without plates then. By `placeOf`. */
type Raised = Record<string, { weight: number; empty: number }>;

const placeOf = ({ id, exercise_id: on, machine_id: machine }: Omit<Placed, 'weight' | 'unit' | 'reps'>): string => JSON.stringify([id, on, machine]);
const twoDigits = (value: number): number => Math.round(value * 100) / 100;

async function readRaised(tx: Db): Promise<Raised> {
  const [row] = await tx.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [RAISED]);
  return row ? JSON.parse(row.value) as Raised : {};
}

async function saveRaised(tx: Db, raised: Raised): Promise<void> {
  await tx.run('DELETE FROM local WHERE key = ?', [RAISED]);
  if (Object.keys(raised).length > 0) await tx.run('INSERT INTO local (key, value) VALUES (?, ?)', [RAISED, JSON.stringify(raised)]);
}

/** Gives the weight without plates that was entered for where a set is, in pounds, or 0. A barbell always had its bar. */
async function emptyWeights(tx: Db): Promise<(set: Omit<Placed, 'weight' | 'unit' | 'reps'>) => number> {
  const groups = await machineGroups(tx);
  const exercises = new Map((await tx.all<{ id: string; kind: Kind; bar_weight: number | null; bar_unit: Unit | null }>(
    'SELECT id, kind, bar_weight, bar_unit FROM exercises')).map((row) => [row.id, row]));
  return ({ exercise_id: on, machine_id: machineId }) => {
    const exercise = exercises.get(on);
    if (!exercise || exercise.kind === 'barbell') return 0;
    const machine = machineId === null || !usesMachines(exercise.kind) ? undefined : groups.get(machineId)?.end;
    const [weight, unit] = machine?.empty_weight ? [machine.empty_weight, machine.empty_unit] : [exercise.bar_weight ?? 0, exercise.bar_unit];
    return convert(weight, unit ?? 'lb', 'lb');
  };
}

async function rememberRaised(tx: Db, { sets: which }: Part, leaving: Set<string>): Promise<void> {
  // An answer can have taken a set elsewhere meanwhile. What was kept about where it was before stays.
  const raised = await readRaised(tx);
  const emptyFor = await emptyWeights(tx);
  const sets = await tx.all<Placed>(
    `SELECT id, exercise_id, machine_id, weight, unit, reps FROM sets WHERE id ${which.are} AND weight IS NOT NULL`, which.params);
  for (const set of sets) {
    delete raised[placeOf(set)];
    const empty = set.machine_id !== null && leaving.has(set.machine_id) ? 0 : emptyFor(set);
    if (empty > 0) raised[placeOf(set)] = { weight: twoDigits(convert(set.weight, set.unit ?? 'lb', 'lb')), empty };
  }
  await saveRaised(tx, raised);
}

/** What was added to the sets of one place, or null: the weight without plates, or what most got before that was changed. */
function addedTo(sets: { more: number; empty: number }[]): number | null {
  const same = sets.find(({ more, empty }) => Math.abs(more - empty) < 0.02);
  if (same) return same.more;
  const counts = new Map<number, number>();
  for (const { more } of sets) if (more > 0) counts.set(more, (counts.get(more) ?? 0) + 1);
  const [most] = [...counts].sort((a, b) => b[1] - a[1]);
  // A few corrections can be alike by chance.
  return most && most[1] >= 3 && most[1] > sets.length / 2 ? most[0] : null;
}

/**
 * Changes the new sets, which are not written yet, by the weight without plates that holds now. Those in `there` came
 * earlier, with what they weigh in the file. When they had it added, new ones beside them get it too.
 */
async function raiseAgain(tx: Db, sets: Placed[], there: (Placed & { inFile: number })[]): Promise<void> {
  const raised = await readRaised(tx);
  const emptyFor = await emptyWeights(tx);
  interface Now { more: number; empty: number }
  const places = new Map<string, { back: (Now & { set: Placed; was: number })[]; first: Placed[]; there: Now[] }>();
  const at = ({ exercise_id: on, machine_id: machine }: Placed) => {
    const place = JSON.stringify([on, machine]);
    if (!places.has(place)) places.set(place, { back: [], first: [], there: [] });
    return places.get(place)!;
  };
  for (const set of sets) {
    const old = raised[placeOf(set)] as Raised[string] | undefined;
    delete raised[placeOf(set)];
    // Holds do not go by weight.
    if (set.reps === null) continue;
    if (old) at(set).back.push({ set, more: twoDigits(old.weight - convert(set.weight, set.unit ?? 'lb', 'lb')), was: old.weight, empty: old.empty });
    else if (emptyFor(set) > 0) at(set).first.push(set);
  }
  for (const set of there) {
    const empty = set.reps === null || set.weight === null ? 0 : emptyFor(set);
    if (empty > 0) at(set).there.push({ more: twoDigits(convert(set.weight, set.unit ?? 'lb', 'lb') - set.inFile), empty });
  }
  const raise = (set: Placed) => { set.weight = twoDigits(set.weight + convert(emptyFor(set), 'lb', set.unit ?? 'lb')); };
  for (const { back, first, there: beside } of places.values()) {
    const added = addedTo([...back, ...beside]);
    // One that was corrected since had it too, unless it weighs less than that.
    if (added !== null) back.filter(({ more, was }) => more === added || (more !== 0 && was >= added)).forEach(({ set }) => raise(set));
    if (addedTo(beside) !== null) first.forEach(raise);
  }
  await saveRaised(tx, raised);
}

/** The rows of a table that belong to a part of the imports, as the end of a condition on their id. */
interface Which { are: string; params: string[] }

/** A part of what was imported. `made` are the ends of the ids of its own exercises and machines, as GLOB patterns. */
interface Part { sets: Which; bodyWeights: Which; made: string[] }

/** The body weights of a file, in place of the id of an exercise. */
export const WEIGHTS = 'weights';

/** Without `only`, all that came from files of the same app. `home` and `both` are as for the import. */
export interface PartOfFile { data: FitnotesData; only?: number | typeof WEIGHTS; home?: Set<number>; both?: Set<number> }

const NONE: Which = { are: 'IS NULL', params: [] };
const like = (pattern: string): Which => ({ are: `GLOB '${pattern}'`, params: [] });
const oneOf = (ids: string[]): Which => ({ are: 'IN (SELECT value FROM json_each(?))', params: [JSON.stringify(ids)] });

const setsOf = (data: FitnotesData, id: number): string[] =>
  data.sets.filter(({ exerciseId }) => exerciseId === id).map((set) => `fn-set-${idStart(data)}${set.id}`);

function partOf(of: PartOfFile | undefined): Part {
  if (!of) return { sets: like('fn-set-*'), bodyWeights: like('fn-bw-*'), made: ['*'] };
  const { data, only } = of;
  const start = idStart(data);
  if (only === WEIGHTS) return { sets: NONE, bodyWeights: oneOf(data.bodyWeights.map(({ id }) => `fn-bw-${id}`)), made: [] };
  if (only !== undefined) return { sets: oneOf(setsOf(data, only)), bodyWeights: NONE, made: [`${start}${only}`, `${start}${only}|*`] };
  const mine = data.from ? `${start}*` : '[0-9]*';
  return { sets: like(`fn-set-${mine}`), bodyWeights: data.from ? NONE : like('fn-bw-*'), made: [mine] };
}

const storeAt = (tx: Db, time: number) => createStore(tx, { now: () => time, newId: () => { throw new Error('An imported row has no id'); } });

// What an import put over a change by hand, such as "not at this gym", has to be dated after that, or a restore would bring the
// change back. So its date does not tell that it is from an import. That is kept on this phone only, with what was there.

/** `updatedAt` is that of the new row: dated otherwise, it was changed since. `isOnly` is for Home, when it is done nowhere else. */
interface PlacedOver { table: 'machine_gyms' | 'exercise_gyms'; id: string; updatedAt: number; was: { deleted: number; available?: number }; isOnly?: true }

async function readPlacedOver(tx: Db): Promise<PlacedOver[]> {
  const [row] = await tx.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [PLACED_OVER]);
  return row ? JSON.parse(row.value) as PlacedOver[] : [];
}

async function savePlacedOver(tx: Db, all: PlacedOver[]): Promise<void> {
  await tx.run('DELETE FROM local WHERE key = ?', [PLACED_OVER]);
  if (all.length > 0) await tx.run('INSERT INTO local (key, value) VALUES (?, ?)', [PLACED_OVER, JSON.stringify(all)]);
}

/** Puts a machine or an exercise where the owner said it is, also where it was taken out before. */
async function place(tx: Db, table: PlacedOver['table'], link: Record<string, string>): Promise<void> {
  const id = pairId(table, link)!;
  const [held] = await tx.all<{ updated_at: number; deleted: number; available?: number }>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
  if (held?.deleted === 0 && held.available !== 0) return;
  // Even, as IS_PLACED has it.
  const time = held ? Math.max(FIRST_PLACED, held.updated_at + 1 + (held.updated_at + 1) % 2) : FIRST_PLACED;
  await storeAt(tx, time).put(table, { ...link, ...(table === 'exercise_gyms' && { available: 1 }) });
  if (!held) return;
  const was = { deleted: held.deleted, ...(held.available !== undefined && { available: held.available }) };
  await savePlacedOver(tx, [...(await readPlacedOver(tx)).filter((one) => one.id !== id), { table, id, updatedAt: time, was }]);
}

/** Says of such a row of Home whether it is done nowhere else. */
async function markOver(tx: Db, id: string, isOnly: boolean): Promise<void> {
  const all = await readPlacedOver(tx);
  const one = all.find((each) => each.id === id);
  if (!one || (one.isOnly ?? false) === isOnly) return;
  if (isOnly) one.isOnly = true;
  else delete one.isOnly;
  await savePlacedOver(tx, all);
}

/** What was there before such a row comes back, dated after it, unless the row `isNeeded` by what is still imported, or `stays`. */
async function takeBackOver(tx: Db, table: PlacedOver['table'], { isNeeded, stays }: { isNeeded: string; stays: string }): Promise<void> {
  const kept: PlacedOver[] = [];
  const all = await readPlacedOver(tx);
  if (all.length === 0) return;
  for (const one of all) {
    if (one.table !== table) {
      kept.push(one);
      continue;
    }
    const [row] = await tx.all<{ updated_at: number; isNeeded: number; stays: number }>(
      `SELECT updated_at, (${isNeeded}) AS isNeeded, (${stays}) AS stays FROM ${table} WHERE id = ?`, [one.id]);
    if (row?.updated_at !== one.updatedAt) continue;
    if (row.isNeeded) kept.push(one);
    else if (!row.stays) await storeAt(tx, 0).put(table, { id: one.id, ...one.was });
  }
  await savePlacedOver(tx, kept);
}

/** A set logged there by hand, or a machine there, keeps the exercise of a row of `exercise_gyms` at its gym. */
const isUsed = (since = '') => `(EXISTS (SELECT 1 FROM sets s JOIN workouts w ON w.id = s.workout_id
    WHERE ${since}s.exercise_id = exercise_gyms.exercise_id AND s.id NOT GLOB 'fn-set-*' AND s.deleted = 0 AND w.gym_id = exercise_gyms.gym_id AND w.deleted = 0)
  OR EXISTS (SELECT 1 FROM machine_gyms l JOIN machines m ON m.id = l.machine_id
    WHERE m.exercise_id = exercise_gyms.exercise_id AND l.gym_id = exercise_gyms.gym_id AND l.deleted = 0 AND m.deleted = 0))`;
const IS_USED = isUsed();
const IS_USED_SINCE = isUsed('s.logged_at > exercise_gyms.updated_at AND ');
const IS_PLACED_OVER = `id IN (SELECT json_extract(value, '$.id') FROM json_each((SELECT value FROM local WHERE key = '${PLACED_OVER}')))`;
/** A machine that an import put at the gym of a row of `exercise_gyms`. */
const HAS_PLACED = `EXISTS (SELECT 1 FROM (SELECT machine_id, gym_id FROM machine_gyms WHERE deleted = 0 AND (${IS_PLACED} OR ${IS_PLACED_OVER})) l
  JOIN machines m ON m.id = l.machine_id WHERE m.exercise_id = exercise_gyms.exercise_id AND l.gym_id = exercise_gyms.gym_id AND m.deleted = 0)`;

/**
 * Takes the machines of an import that stay out of the gyms they were put at, and then the exercises without such a machine.
 * What something else needs there stays, and is no longer from an import. For exercises at Home, `listAtHome` does it.
 */
async function takePlacesBack(tx: Db, made: string[]): Promise<void> {
  if (made.length === 0) return;
  const isMine = `(${made.map((end) => `machine_id GLOB 'fn-m-${end}'`).join(' OR ')})`;
  const mine = `deleted = 0 AND ${IS_PLACED} AND ${isMine}`;
  const isLogged = (since = '') => `EXISTS (SELECT 1 FROM sets s JOIN workouts w ON w.id = s.workout_id
    WHERE ${since}s.machine_id = machine_gyms.machine_id AND s.deleted = 0 AND w.gym_id = machine_gyms.gym_id AND w.deleted = 0)`;
  // What was hidden had its earlier sets there too.
  await takeBackOver(tx, 'machine_gyms', { isNeeded: `NOT ${isMine}`, stays: isLogged('s.logged_at > machine_gyms.updated_at AND ') });
  await tx.run(`DELETE FROM machine_gyms WHERE ${mine} AND NOT ${isLogged()}`);
  await tx.run(`UPDATE machine_gyms SET updated_at = updated_at + 1, dirty = 1 WHERE ${mine}`);
  // One without a machine is for `listAtHome`, as long as something of it is imported.
  const isFreeHome = `gym_id = '${HOME.id}' AND EXISTS (SELECT 1 FROM sets s WHERE s.exercise_id = exercise_gyms.exercise_id AND s.id GLOB 'fn-set-*' AND s.machine_id IS NULL)`;
  await takeBackOver(tx, 'exercise_gyms', { isNeeded: `(${HAS_PLACED}) OR (${isFreeHome})`, stays: IS_USED_SINCE });
  const over = `gym_id <> '${HOME.id}' AND deleted = 0 AND available = 1 AND ${IS_PLACED} AND NOT ${HAS_PLACED}`;
  await tx.run(`DELETE FROM exercise_gyms WHERE ${over} AND NOT ${IS_USED}`);
  await tx.run(`UPDATE exercise_gyms SET updated_at = updated_at + 1, dirty = 1 WHERE ${over}`);
}

/**
 * Puts those of the given exercises that were only done at home on the list of Home, by the imported sets that are there, and
 * those that are at Home among other places, dated as `place` does. `atGym` are those that an import now brought something for
 * that was done at a gym. One without machines is then at both, and one with machines is taken off, when an import put it
 * there. What was put there or taken off it by hand stays as it
 * is, unless a machine was now said to be there: then it is in `placed`. What a set logged there had put on it gets an even
 * number, by which `listAt` tells that it is from an import.
 */
async function listAtHome(
  tx: Db, data: FitnotesData, { home = new Set(), both = new Set() }: Pick<ImportMore, 'home' | 'both'>, exerciseIds: Set<string>,
  atGym?: Set<string>, placed = new Set<string>(),
): Promise<void> {
  const store = storeAt(tx, 0);
  const start = `fn-set-${idStart(data)}`;
  const exerciseOf = new Map(data.sets.map((set) => [`${start}${set.id}`, set.exerciseId]));
  const isOnlyHome = new Map<string, boolean>();
  const isAtHome = new Set<string>();
  /** Those with sets of another file, which does not tell here where they were done. */
  const hasOthers = new Set<string>();
  const homeMachines = new Map<string, Set<string>>();
  for (const { id, on, machine } of await tx.all<{ id: string; on: string; machine: string | null }>(
    `SELECT id, exercise_id AS "on", machine_id AS machine FROM sets WHERE id GLOB 'fn-set-*'`)) {
    const from = exerciseOf.get(id);
    if (from === undefined) hasOthers.add(on);
    if (from === undefined || !exerciseIds.has(on)) continue;
    if (home.has(from) || both.has(from)) isAtHome.add(on);
    isOnlyHome.set(on, (isOnlyHome.get(on) ?? true) && home.has(from));
    if (machine !== null && home.has(from)) homeMachines.set(on, (homeMachines.get(on) ?? new Set()).add(machine));
  }
  const withMachine = new Set((await tx.all<{ id: string }>(
    `SELECT m.exercise_id AS id FROM (SELECT machine_id FROM machine_gyms WHERE gym_id = ? AND deleted = 0 AND (${IS_PLACED} OR ${IS_PLACED_OVER})) l
     JOIN machines m ON m.id = l.machine_id WHERE m.deleted = 0`, [HOME.id])).map(({ id }) => id));
  const asksGyms = (await store.list<{ id: string }>('gyms')).some(({ id }) => id !== HOME.id);
  for (const exerciseId of exerciseIds) {
    const exercise = await store.get<{ kind: Kind }>('exercises', exerciseId);
    if (!exercise) continue;
    const link = { exercise_id: exerciseId, gym_id: HOME.id };
    const id = pairId('exercise_gyms', link)!;
    const put = (time: number) => storeAt(tx, time).put('exercise_gyms', { ...link, available: 1 });
    const isFree = !usesMachines(exercise.kind);
    const [present] = await tx.all<{ updated_at: number; isOn: number; isHidden: number; isUsed: number }>(
      `SELECT updated_at, (deleted = 0 AND available = 1) AS isOn, (deleted = 0 AND available = 0) AS isHidden, ${IS_USED} AS isUsed FROM exercise_gyms WHERE id = ?`, [id]);
    // Before gyms were asked, one done at home went on the list without its machine. It stays when another machine comes that is
    // elsewhere.
    const isListed = present?.isOn === 1 && present.updated_at < FIRST_PLACED && present.updated_at % 2 === 0;
    if (asksGyms && isListed && (!isOnlyHome.get(exerciseId) || withMachine.has(exerciseId))) {
      for (const machineId of homeMachines.get(exerciseId) ?? []) {
        await place(tx, 'machine_gyms', { machine_id: machineId, gym_id: HOME.id });
        withMachine.add(exerciseId);
      }
    }
    const over = (await readPlacedOver(tx)).find((one) => one.id === id && one.updatedAt === present?.updated_at);
    const wantedFree = (): number | null => {
      const isFromImport = present?.isOn === 1 && (over !== undefined || (present.updated_at < FIRST_BY_HAND && present.updated_at % 2 === 0));
      const isAlsoGym = isFromImport && (over ? !over.isOnly : present.updated_at >= FIRST_PLACED);
      // An import takes nothing off. The answers by which it was put there can be gone, such as after a restore.
      if (atGym && isFromImport) return isAlsoGym || atGym.has(exerciseId) ? FIRST_PLACED : 0;
      const others = hasOthers.has(exerciseId);
      if (!isAtHome.has(exerciseId) && !(others && isFromImport)) return null;
      return isOnlyHome.get(exerciseId) === false || (others && (!isFromImport || isAlsoGym)) ? FIRST_PLACED : 0;
    };
    const wanted = isFree ? wantedFree() : withMachine.has(exerciseId) ? FIRST_PLACED : isOnlyHome.get(exerciseId) ? 0 : null;
    if (!present) {
      if (wanted !== null) await put(wanted);
      continue;
    }
    const { updated_at: time, isOn, isHidden, isUsed } = present;
    if (time >= FIRST_BY_HAND || isHidden) {
      if (!isOn && placed.has(exerciseId)) await place(tx, 'exercise_gyms', link);
      if (!isFree) continue;
      if (wanted !== null) await markOver(tx, id, wanted === 0);
      else if (over) await takeBackOver(tx, 'exercise_gyms', { isNeeded: `id <> '${id.replaceAll("'", "''")}'`, stays: IS_USED_SINCE });
      continue;
    }
    if (!isOn || time % 2 === 1) {
      // One that is there for a set is only dated anew when it is done nowhere else.
      if (wanted !== null && (!isOn || wanted === 0)) await put(wanted);
      continue;
    }
    const isPlaced = time >= FIRST_PLACED;
    if (wanted === null ? !isPlaced && !atGym?.has(exerciseId) : isPlaced === (wanted === FIRST_PLACED)) continue;
    if (wanted !== null) {
      // The online backup would keep the later date.
      if (wanted === 0 && await isSent(tx)) continue;
      if (wanted === 0) await tx.run('DELETE FROM exercise_gyms WHERE id = ?', [id]);
      await put(wanted);
    } else if (isUsed) await tx.run('UPDATE exercise_gyms SET updated_at = updated_at + 1, dirty = 1 WHERE id = ?', [id]);
    // The online backup would bring back a row that is gone for good.
    else if (await isSent(tx)) await store.remove('exercise_gyms', id);
    else await tx.run('DELETE FROM exercise_gyms WHERE id = ?', [id]);
  }
}

/** What there is of the import, or null when there is nothing. */
export interface Found extends Imported {
  /** How many of the sets were changed since. */
  changed: number;
  /** Whether the owner changed an exercise or a machine, or put one in a gym, that goes with it. */
  losesChanges: boolean;
  /** An online backup may have it, so that it cannot be taken back any more. */
  isSent: boolean;
}

/** What goes with a part of the imports, each as a list in JSON: what no set needs that stays. */
interface Going { machines: string; exercises: string; workouts: string }

async function whatGoes(db: Db, { sets: which, made }: Part): Promise<Going> {
  // The sets logged by hand, and all of the imports that stay.
  const staying = `sets s WHERE NOT (s.id ${which.are}) AND (s.deleted = 0 OR s.id GLOB 'fn-set-*')`;
  const isMade = (kind: 'ex' | 'm'): string => (made.length === 0 ? '0' : `(${made.map((end) => `id GLOB 'fn-${kind}-${end}'`).join(' OR ')})`);
  // One can also be on an exercise that was added for another, which stayed only for this.
  const exercises = (await db.all<{ id: string }>(
    `SELECT id FROM exercises WHERE id GLOB 'fn-ex-*' AND (${isMade('ex')} OR id IN (SELECT exercise_id FROM sets WHERE id ${which.are}))
       AND id NOT IN (SELECT s.exercise_id FROM ${staying})`, [...which.params, ...which.params])).map(({ id }) => id);
  const workouts = await db.all<{ id: string }>(
    `SELECT id FROM workouts WHERE id GLOB 'fn-w-*' AND id NOT IN (SELECT s.workout_id FROM ${staying})
       AND (id IN (SELECT workout_id FROM sets WHERE id ${which.are}) OR id NOT IN (SELECT workout_id FROM sets))`, [...which.params, ...which.params]);

  const machines = await db.all<{ id: string; exercise_id: string; merged_into: string | null; isMade: number }>(
    `SELECT id, exercise_id, merged_into, ${isMade('m')} AS isMade FROM machines`);
  const into = new Map(machines.map(({ id, merged_into }) => [id, merged_into]));
  const used = new Set((await db.all<{ machine_id: string | null }>(`SELECT DISTINCT s.machine_id FROM ${staying}`, which.params)).map((set) => set.machine_id));
  // Also what they were joined with. A set takes what is added while it is gone through.
  for (const id of used) used.add(into.get(id!) ?? null);
  return {
    machines: JSON.stringify(machines.filter(({ id, exercise_id: on, isMade }) => (isMade && !used.has(id)) || exercises.includes(on)).map(({ id }) => id)),
    exercises: JSON.stringify(exercises), workouts: JSON.stringify(workouts.map(({ id }) => id)),
  };
}

/** A page can have been sent without an answer. From the first try on, one of these is there. */
async function isSent(db: Db): Promise<boolean> {
  const [{ sent }] = await db.all<{ sent: number }>(
    `SELECT EXISTS (SELECT 1 FROM local WHERE ${IS_SYNCED})
       ${['sets', 'workouts', 'body_weights', 'machines', 'exercises'].map((table) => `OR EXISTS (SELECT 1 FROM ${table} WHERE id GLOB 'fn-*' AND dirty = 0)`).join(' ')} AS sent`);
  return sent === 1;
}

/** Of all imports, or of a part of one. */
export async function readImported(db: Db, of?: PartOfFile): Promise<Found | null> {
  const part = partOf(of);
  const [found] = await db.all<{ workouts: number; sets: number; changed: number }>(
    `SELECT COUNT(DISTINCT workout_id) AS workouts, COUNT(*) AS sets, COUNT(CASE WHEN updated_at >= ${FIRST_BY_HAND} THEN 1 END) AS changed
     FROM sets WHERE id ${part.sets.are} AND deleted = 0`, part.sets.params);
  const [{ bodyWeights }] = await db.all<{ bodyWeights: number }>(
    `SELECT COUNT(*) AS bodyWeights FROM body_weights WHERE id ${part.bodyWeights.are} AND deleted = 0 AND updated_at < ${FIRST_BY_HAND}`, part.bodyWeights.params);
  if (found.sets + bodyWeights === 0) return null;
  const { machines, exercises } = await whatGoes(db, part);
  const isLost = (table: string, column: string): string =>
    `EXISTS (SELECT 1 FROM ${table} WHERE ${column} IN (SELECT value FROM json_each(?)) AND deleted = 0 AND updated_at >= ${FIRST_BY_HAND})`;
  const [{ loses }] = await db.all<{ loses: number }>(
    `SELECT ${isLost('machines', 'id')} OR ${isLost('machine_gyms', 'machine_id')} OR ${isLost('exercises', 'id')} OR ${isLost('exercise_gyms', 'exercise_id')} AS loses`,
    [machines, machines, exercises, exercises]);
  return { ...found, bodyWeights, losesChanges: loses === 1, isSent: await isSent(db) };
}

/** What is here of one exercise of a file, or of its body weights. */
export interface Here {
  /** How many rows came here, also those deleted since. */
  there: number;
  /** How many an import would add. */
  fresh: number;
  /** What most of its sets are on, or null without any. */
  exerciseId: string | null;
  /** The id of a row that is only here once all are. */
  last: string | null;
}
export interface HereOf {
  exercises: Map<number, Here>;
  weights: Here;
  /** What the weights of the file were taken for, once some are here. */
  unit: Unit | null;
}

export async function readHere(db: Db, data: FitnotesData): Promise<HereOf> {
  const start = idStart(data);
  const most = <T>(counts: Map<T, number>): T | null => [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const add = <T>(counts: Map<T, number>, one: T) => { counts.set(one, (counts.get(one) ?? 0) + 1); };
  const held = new Map((await db.all<{ id: string; on: string; unit: Unit | null }>(
    `SELECT id, exercise_id AS "on", unit FROM sets WHERE id GLOB 'fn-set-${start}*'`)).map((row) => [row.id, row]));
  const deletedDays = new Set((await db.all<{ id: string }>("SELECT id FROM workouts WHERE id GLOB 'fn-w-*' AND deleted = 1")).map(({ id }) => id));

  const exercises = new Map<number, Here>(data.exercises.map(({ id }) => [id, { there: 0, fresh: 0, exerciseId: null, last: null }]));
  const places = new Map<number, Map<string, number>>(data.exercises.map(({ id }) => [id, new Map()]));
  const units = new Map<Unit | null, number>();
  for (const set of data.sets) {
    const id = `fn-set-${start}${set.id}`;
    const here = exercises.get(set.exerciseId)!;
    const row = held.get(id);
    if (row) {
      here.there++;
      add(places.get(set.exerciseId)!, row.on);
      add(units, row.unit);
    } else if (isKept(set) && !deletedDays.has(`fn-w-${start}${set.date}`)) here.fresh++;
    else continue;
    if (!row || here.fresh === 0) here.last = id;
  }
  for (const [id, here] of exercises) here.exerciseId = most(places.get(id)!);

  const weighed = await db.all<{ id: string; date: LocalDate; isOwn: number }>("SELECT id, date, id NOT GLOB 'fn-bw-*' AND deleted = 0 AS isOwn FROM body_weights");
  const heldWeights = new Set(weighed.map(({ id }) => id));
  const ownDays = new Set(weighed.filter(({ isOwn }) => isOwn).map(({ date }) => date));
  const weights: Here = { there: 0, fresh: 0, exerciseId: null, last: null };
  for (const { id: number, date } of data.bodyWeights) {
    const id = `fn-bw-${number}`;
    const isHeld = heldWeights.has(id);
    if (isHeld) weights.there++;
    else if (!ownDays.has(date)) weights.fresh++;
    else continue;
    if (!isHeld || weights.fresh === 0) weights.last = id;
  }
  return { exercises, weights, unit: most(units) };
}

/**
 * Takes the imports back, or a part of one, also what was changed of it since, as if it had never been there. What the owner
 * logged stays, with the exercise, the machine and the old workout it is on, and so does the rest of an import. The rows are
 * deleted for real, since nothing else has them yet.
 */
export function removeFitnotes(db: Db, of?: PartOfFile): Promise<void> {
  const part = partOf(of);
  const { sets, bodyWeights, made } = part;
  return db.transaction(async (tx) => {
    const [{ any }] = await tx.all<{ any: number }>(
      `SELECT EXISTS (SELECT 1 FROM sets WHERE id ${sets.are}) OR EXISTS (SELECT 1 FROM body_weights WHERE id ${bodyWeights.are}) AS "any"`, [...sets.params, ...bodyWeights.params]);
    if (!any) return;
    if (await isSent(tx)) throw new Error('The import can be in the online backup already');
    const { machines, exercises, workouts } = await whatGoes(tx, part);
    await rememberRaised(tx, part, new Set(JSON.parse(machines) as string[]));

    const touched = (await tx.all<{ id: string }>(`SELECT DISTINCT exercise_id AS id FROM sets WHERE id ${sets.are}`, sets.params)).map(({ id }) => id);
    await tx.run(`DELETE FROM settings WHERE id GLOB 'includes-empty|fn-set-*' AND substr(id, ${'includes-empty|'.length + 1}) ${sets.are}`, sets.params);
    await tx.run(`DELETE FROM sets WHERE id ${sets.are}`, sets.params);

    await tx.run('DELETE FROM workouts WHERE id IN (SELECT value FROM json_each(?))', [workouts]);
    await tx.run('DELETE FROM exercises WHERE id IN (SELECT value FROM json_each(?))', [exercises]);
    await tx.run('DELETE FROM exercise_gyms WHERE exercise_id IN (SELECT value FROM json_each(?))', [exercises]);
    await tx.run('DELETE FROM machines WHERE id IN (SELECT value FROM json_each(?))', [machines]);
    await tx.run('DELETE FROM machine_gyms WHERE machine_id IN (SELECT value FROM json_each(?))', [machines]);
    // One of the owner's that was joined with such a machine stands for itself again.
    await tx.run(
      'UPDATE machines SET merged_into = NULL, updated_at = updated_at + 1, dirty = 1 WHERE merged_into IN (SELECT value FROM json_each(?))', [machines]);
    await takePlacesBack(tx, made);

    const stillImported = new Set((await tx.all<{ id: string }>("SELECT DISTINCT exercise_id AS id FROM sets WHERE id GLOB 'fn-set-*'")).map(({ id }) => id));
    const over = JSON.stringify(touched.filter((id) => !stillImported.has(id)));
    await tx.run(
      `DELETE FROM exercise_gyms WHERE gym_id = ? AND exercise_id IN (SELECT value FROM json_each(?))
         AND (updated_at < ${FIRST_BY_HAND} OR deleted = 1 OR available = 0)
         AND NOT ${IS_USED}`, [HOME.id, over]);
    // What stays for a set logged at Home, or a machine there, is no longer from an import.
    await tx.run(
      `UPDATE exercise_gyms SET updated_at = updated_at + 1, dirty = 1
       WHERE gym_id = ? AND deleted = 0 AND available = 1 AND updated_at < ${FIRST_BY_HAND} AND updated_at % 2 = 0
         AND exercise_id NOT IN (SELECT exercise_id FROM sets WHERE id GLOB 'fn-set-*')`, [HOME.id]);
    if (of) await listAtHome(tx, of.data, of, new Set(touched));
    await forgetDaysBefore(tx, stillImported);

    // One that the owner saved over an imported one is theirs.
    await tx.run(
      `UPDATE body_weights SET id = 'bw-' || lower(hex(randomblob(16))) WHERE id ${bodyWeights.are} AND deleted = 0 AND updated_at >= ${FIRST_BY_HAND}`, bodyWeights.params);
    await tx.run(`DELETE FROM body_weights WHERE id ${bodyWeights.are}`, bodyWeights.params);
  });
}

/** Keeps them only for the exercises that still have an imported set. */
async function forgetDaysBefore(tx: Db, stillImported: Set<string>): Promise<void> {
  const [row] = await tx.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [BEFORE_IMPORT]);
  if (!row) return;
  const kept = Object.entries(JSON.parse(row.value) as object).filter(([id]) => stillImported.has(id));
  if (kept.length === 0) await tx.run('DELETE FROM local WHERE key = ?', [BEFORE_IMPORT]);
  else await tx.run('UPDATE local SET value = ? WHERE key = ?', [JSON.stringify(Object.fromEntries(kept)), BEFORE_IMPORT]);
}
