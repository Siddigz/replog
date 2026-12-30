// Reads a backup of the FitNotes app, copies its workouts and body weights into the database, and takes them back.
import { isLocalDate, toLocal } from '../core/dates';
import { HOME } from '../core/home';
import type { Candidate } from '../core/next';
import type { Kind, LocalDate, Measure, Muscle, Unit } from '../core/types';
import { convert, roundToStep } from '../core/units';
import { insertRows } from './bulk';
import type { Db } from './db';
import { machineGroups } from './machines';
import { FIRST_BY_HAND, createStore, usesMachines } from './store';
import { checkRows } from './transfer';
import { MAX_TEXT, columnsOf, pairId } from './values';

/** The file is not a FitNotes backup, or is a damaged one. The message says which, for the owner. */
export class NotFitnotesError extends Error {}

/** What an exercise was to become cannot be used. The message is for the owner. */
export class ChoiceError extends Error {}

export interface FitnotesData {
  /** Only those with sets. `home` is set for one whose category has "home" in its name. */
  exercises: { id: number; name: string; measure: Measure; sets: number; home?: true }[];
  sets: { id: number; exerciseId: number; date: LocalDate; weightLb: number; reps: number | null; seconds: number | null }[];
  bodyWeights: { id: number; date: LocalDate; time: string; value: number; unit: Unit }[];
}
/** `leftOut` is set for one that is better not imported. */
export interface Match { fitnotesId: number; name: string; exerciseId: string | null; sure: boolean; leftOut?: true }

const TIMED_TYPE = 1;                            // FitNotes' exercise_type_id for a hold
const UNITS: Record<string, Unit> = { lbs: 'lb', kgs: 'kg' };

function check(good: boolean, what: string): void {
  if (!good) throw new NotFitnotesError(`This FitNotes backup is damaged: it has a bad ${what}.`);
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

async function query(source: Db, sql: string): Promise<Raw[]> {
  try {
    return await source.all<Raw>(sql);
  } catch (error) {
    const isOther = /no such (table|column)/.test(String(error));
    throw new NotFitnotesError(isOther ? 'This file is not a FitNotes backup.' : 'This file is damaged and cannot be read.');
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
  const logged = await query(source,
    `SELECT t._id AS id, t.exercise_id AS exerciseId, t.date AS date, t.metric_weight AS kg, t.reps AS reps,
       t.duration_seconds AS seconds, e.name AS name, e.exercise_type_id AS type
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
  const sets = logged.map((row) => {
    const exerciseId = number(row.exerciseId, 'exercise id');
    check(typeof row.name === 'string', 'exercise name');
    const timed = row.type === TIMED_TYPE;
    const exercise = exercises.get(exerciseId)
      ?? { id: exerciseId, name: row.name as string, measure: timed ? 'time' : 'reps', sets: 0, ...(home.has(exerciseId) && { home: true }) };
    exercise.sets++;
    exercises.set(exerciseId, exercise);
    return {
      id: number(row.id, 'set id'),
      exerciseId,
      date: day(row.date),
      weightLb: roundToStep(convert(notNegative(row.kg ?? 0, 'weight'), 'kg', 'lb'), 0.5),
      reps: timed ? null : count(row.reps, 'rep count'),
      seconds: timed ? count(row.seconds, 'duration') : null,
    };
  });

  const bodyWeights = weighed.map((row) => {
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

  return { exercises: [...exercises.values()].sort((a, b) => a.id - b.id), sets, bodyWeights };
}

function singular(word: string): string {
  if (/(ss|ch|sh|x)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('flyes')) return word.slice(0, -2);
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/[^s]s$/.test(word)) return word.slice(0, -1);
  return word;
}

// Movements that are written as one word, two words or with a hyphen.
const COMPOUNDS = /\b(chin|pull|push|sit|step) (ups?|downs?)\b|\b(dead) (hangs?|lifts?)\b/g;

/** A name as a set of lower-case words, with plurals, compounds and a common misspelling made alike. */
export function words(name: string): Set<string> {
  const plain = name.toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
  const found = plain.replace(COMPOUNDS, (pair) => pair.replace(' ', '')).split(' ').filter(Boolean);
  return new Set(found.map(singular).map((word) => (word === 'dumbell' ? 'dumbbell' : word)));
}

/** Shared words divided by all distinct words of both names. */
export function likeness(a: Set<string>, b: Set<string>): number {
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared === 0 ? 0 : shared / (a.size + b.size - shared);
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
];

/** An exercise of the library. Without a `measure` it can stand for any. */
type Named = Pick<Candidate, 'id' | 'name' | 'common'> & { measure?: Measure };

export function matchExercises(data: FitnotesData, library: Named[]): Match[] {
  const all = [...library]
    .sort((a, b) => a.common - b.common)
    .map(({ id, name, measure }) => ({ id, measure, words: words(name) }));
  return data.exercises.map(({ id, name, measure }) => {
    const own = words(name);
    const named = all.filter((one) => one.measure === undefined || one.measure === measure);
    const hint = HINTS.find((one) => likeness(own, words(one.name)) === 1);
    if (hint?.leftOut) return { fitnotesId: id, name, exerciseId: null, sure: true, leftOut: true };
    const known = hint?.ids.find((exerciseId) => named.some((one) => one.id === exerciseId));
    if (known !== undefined) return { fitnotesId: id, name, exerciseId: known, sure: !hint!.unsure };
    let best = { exerciseId: null as string | null, score: 0 };
    for (const candidate of named) {
      const score = likeness(own, candidate.words);
      if (score >= 0.5 && score > best.score) best = { exerciseId: candidate.id, score };
    }
    return { fitnotesId: id, name, exerciseId: best.exerciseId, sure: best.score === 1 };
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

// An import is told from the rest by its rows: they have ids of their own, and are dated 0, or a little later when they were
// taken back or brought again. What the owner changed has a real time. A row on the list of Home has the id that any phone
// gives it, so it is told by its time and by the imported sets of its exercise.
const isRemoved = `deleted = 1 AND updated_at < ${FIRST_BY_HAND}`;
const isUntouched = `deleted = 0 AND updated_at < ${FIRST_BY_HAND}`;

/** What to call a new exercise and what it is. */
export interface OwnExercise { name: string; kind: Kind; muscles: Muscle[] }

export interface ImportMore {
  /** For those that become a new exercise. Without it, one keeps its name and has no kind and no muscles. */
  own?: Map<number, OwnExercise>;
  /** Those done at home. What they become goes on the list of Home, unless something done at a gym becomes the same. */
  home?: Set<number>;
  /** Gets how much is done, up to 1. */
  onShare?(share: number): void;
}

export interface Imported { workouts: number; sets: number; bodyWeights: number }

type NewRow = Record<string, string | number | null> & { id: string };

const PART = 500;

export async function importFitnotes(
  target: Db, data: FitnotesData, choices: Map<number, string | 'new' | 'skip'>, timeZone: string,
  { own, home, onShare }: ImportMore = {},
): Promise<Imported & { skipped: number }> {
  return target.transaction(async (tx) => {
    // A clock at 0 makes any later edit of an imported row newer than the import. Every id is given.
    const store = createStore(tx, {
      now: () => 0,
      newId: () => { throw new Error('An imported row has no id'); },
    });
    /** The rows whose id starts like this, with whether an earlier import was taken back with them. */
    const held = async (table: string, start: string): Promise<Map<string, { deleted: number; removed: number }>> => new Map(
      (await tx.all<{ id: string; deleted: number; removed: number }>(
        `SELECT id, deleted, (${isRemoved}) AS removed FROM "${table}" WHERE id GLOB ?`, [`${start}*`])).map((row) => [row.id, row]));

    const names = new Map<number, string>();
    const measures = new Map<number, Measure>();
    for (const { id, name, measure } of data.exercises) {
      names.set(id, fitting(name));
      measures.set(id, measure);
      const choice = choices.get(id);
      if (choice === undefined) throw new ChoiceError(`No choice for "${name}".`);
      if (choice === 'skip' || choice === 'new') continue;
      if (!await store.get('exercises', choice)) throw new ChoiceError(`No exercise ${choice}, chosen for "${name}". Choose another.`);
    }

    const exercises = await held('exercises', 'fn-ex-');
    /** The exercise a set goes to, adding it if it is a new one. */
    async function exerciseFor(fitnotesId: number): Promise<string> {
      const choice = choices.get(fitnotesId)!;
      if (choice !== 'new') return choice;
      const id = `fn-ex-${fitnotesId}`;
      const found = exercises.get(id);
      if (found?.deleted && !found.removed) {
        throw new ChoiceError(`The exercise added for "${names.get(fitnotesId)}" was deleted. Choose another for it.`);
      }
      if (!found || found.removed) {
        const { name, kind, muscles } = own?.get(fitnotesId) ?? { name: names.get(fitnotesId)!, kind: 'other' as const, muscles: [] };
        await store.put('exercises', {
          id, name: fitting(name), measure: measures.get(fitnotesId)!, kind, primary_muscles: JSON.stringify(muscles),
          everywhere: usesMachines(kind) ? 0 : 1, plates: kind === 'barbell' ? 1 : 0, custom: 1,
        });
        exercises.set(id, { deleted: 0, removed: 0 });
      }
      return id;
    }

    const ownMachines = await held('machines', 'fn-m-');
    const machines = new Map<number, string | null>();     // those made or brought back already
    /** The machine a set goes to. The owner names machines in FitNotes, so each exercise there has its own. */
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
      let machineId = `fn-m-${fitnotesId}`;
      const isFree = (): boolean => !groups.has(machineId) || Boolean(ownMachines.get(machineId)?.removed);
      // Matched to another exercise earlier, or moved to one. That machine keeps its sets, and another is used.
      while (!isFree() && groups.get(machineId)!.end.exercise_id !== exerciseId) machineId += `|${exerciseId}`;
      machines.set(fitnotesId, machineId);

      if (isFree()) {
        await store.put('machines', { id: machineId, exercise_id: exerciseId, name: names.get(fitnotesId)! });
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
    for (const set of [...data.sets].sort((a, b) => a.id - b.id)) {
      const sameDay = days.get(set.date);
      if (sameDay) sameDay.push(set);
      else days.set(set.date, [set]);
    }

    const heldWorkouts = await held('workouts', 'fn-w-');
    const heldSets = new Map<string, { position: number }>();
    // Sets reordered or added by hand since an earlier import may hold the place of a new one.
    const taken = new Map<string, Set<number>>();
    for (const { id, workout_id: workoutId, position } of await tx.all<{ id: string; workout_id: string; position: number }>(
      `SELECT id, workout_id, position FROM sets WHERE (id GLOB 'fn-set-*' OR workout_id GLOB 'fn-w-*') AND NOT (id GLOB 'fn-set-*' AND ${isRemoved})`)) {
      heldSets.set(id, { position });
      taken.set(workoutId, (taken.get(workoutId) ?? new Set()).add(position));
    }

    const added = { workouts: 0, sets: 0, bodyWeights: 0, skipped: 0 };
    const rows = { workouts: [] as NewRow[], sets: [] as NewRow[], body_weights: [] as NewRow[] };
    for (const [date, sets] of days) {
      const workoutId = `fn-w-${date}`;
      const workout = heldWorkouts.get(workoutId);
      // Sets added to a deleted day would never be seen.
      const dayDeleted = Boolean(workout?.deleted && !workout.removed);
      const places = taken.get(workoutId) ?? new Set<number>();
      let noon: number | undefined;
      let position = -1;
      for (const set of sets) {
        const id = `fn-set-${set.id}`;
        const skipped = choices.get(set.exerciseId) === 'skip';
        if (skipped) added.skipped++;
        const present = heldSets.get(id);
        // A set already there keeps its place; one added by a later backup goes after it.
        position = present ? present.position : position + 1;
        if (present || skipped) continue;
        if (dayDeleted) {
          added.skipped++;
          continue;
        }

        const exerciseId = await exerciseFor(set.exerciseId);
        if (places.has(position)) position = Math.max(...places) + 1;
        places.add(position);
        if (noon === undefined) {
          noon = moment(date, '12:00', timeZone);
          // A workout already there keeps its ended_at, so a set added later can be logged just after it.
          if (!workout || workout.removed) {
            rows.workouts.push({
              id: workoutId, gym_id: null, date, started_at: noon, ended_at: noon + sets.length - 1, focus: null,
            });
          }
        }
        rows.sets.push({
          id, workout_id: workoutId, exercise_id: exerciseId, machine_id: await machineFor(set.exerciseId, exerciseId),
          position, weight: set.weightLb, unit: 'lb', reps: set.reps, seconds: set.seconds,
          suggested_reps: null, logged_at: noon + position,
        });
      }
    }

    const heldWeights = await held('body_weights', 'fn-bw-');
    for (const { id, date, time, value, unit } of data.bodyWeights) {
      const present = heldWeights.get(`fn-bw-${id}`);
      if (present && !present.removed) continue;
      rows.body_weights.push({ id: `fn-bw-${id}`, date, measured_at: moment(date, time, timeZone), value, unit });
    }

    await listAtHome(tx, data, choices, home ?? new Set());

    const all = rows.workouts.length + rows.sets.length + rows.body_weights.length;
    let done = 0;
    for (const [table, own] of Object.entries(rows)) {
      const columns = await columnsOf(tx, table);
      const checked = checkRows(table, own.map((row) => ({ ...row, updated_at: 0, deleted: 0 })), columns)
        .map((row) => ({ ...row, dirty: 1 }));
      const names = [...columns.map(({ name }) => name), 'dirty'];
      // One that was taken back earlier comes again as a new one, just newer than that.
      const again = names.filter((name) => name !== 'id' && name !== 'updated_at').map((name) => `"${name}" = excluded."${name}"`);
      for (let start = 0; start < checked.length; start += PART) {
        const part = checked.slice(start, start + PART);
        await insertRows(tx, table, names, part, `ON CONFLICT (id) DO UPDATE SET ${again.join(', ')}, updated_at = "${table}".updated_at + 1`);
        done += part.length;
        onShare?.(done / all);
      }
    }
    if (all === 0) onShare?.(1);
    return { ...added, workouts: rows.workouts.length, sets: rows.sets.length, bodyWeights: rows.body_weights.length };
  });
}

/** Puts what is only done at home on the list of Home. What was there already or was taken off it stays as it is. */
async function listAtHome(tx: Db, data: FitnotesData, choices: Map<number, string | 'new' | 'skip'>, home: Set<number>): Promise<void> {
  const store = createStore(tx, { now: () => 0, newId: () => { throw new Error('An imported row has no id'); } });
  const becomes = (isHome: boolean): string[] => data.exercises
    .filter(({ id }) => choices.get(id) !== 'skip' && home.has(id) === isHome)
    .map(({ id }) => (choices.get(id) === 'new' ? `fn-ex-${id}` : choices.get(id)!));
  const atGym = new Set(becomes(false));
  for (const exerciseId of new Set(becomes(true))) {
    // A new one whose sets were all there or left out was not added.
    if (atGym.has(exerciseId) || !await store.get('exercises', exerciseId)) continue;
    const link = { exercise_id: exerciseId, gym_id: HOME.id };
    const [present] = await tx.all<{ removed: number }>(
      `SELECT (${isRemoved}) AS removed FROM exercise_gyms WHERE id = ?`, [pairId('exercise_gyms', link)]);
    if (!present || present.removed) await store.put('exercise_gyms', { ...link, available: 1 });
  }
}

/** What of the import `removeFitnotes` would take back, or null when there is nothing. */
export async function readImported(db: Db): Promise<Imported | null> {
  const [{ workouts, sets }] = await db.all<{ workouts: number; sets: number }>(
    `SELECT COUNT(DISTINCT workout_id) AS workouts, COUNT(*) AS sets FROM sets WHERE id GLOB 'fn-set-*' AND ${isUntouched}`);
  const [{ bodyWeights }] = await db.all<{ bodyWeights: number }>(
    `SELECT COUNT(*) AS bodyWeights FROM body_weights WHERE id GLOB 'fn-bw-*' AND ${isUntouched}`);
  return sets + bodyWeights > 0 ? { workouts, sets, bodyWeights } : null;
}

/**
 * Takes the import back. What the owner logged or changed since stays, with what it is on. `changed` is the number of
 * imported sets that stay for that. The rows are marked deleted, so that they also go from the other devices, and the same
 * file can be imported again.
 */
export function removeFitnotes(db: Db): Promise<{ sets: number; bodyWeights: number; changed: number }> {
  return db.transaction(async (tx) => {
    const { sets, bodyWeights } = await readImported(tx) ?? { sets: 0, bodyWeights: 0 };
    const remove = (table: string, which: string) => tx.run(
      `UPDATE "${table}" SET deleted = 1, updated_at = updated_at + 1, dirty = 1 WHERE ${isUntouched} AND ${which}`);
    const none = (from: string) => `NOT EXISTS (SELECT 1 FROM ${from})`;

    await remove('sets', "id GLOB 'fn-set-*'");
    await remove('body_weights', "id GLOB 'fn-bw-*'");
    await remove('workouts', `id GLOB 'fn-w-*' AND ${none('sets s WHERE s.workout_id = workouts.id AND s.deleted = 0')}`);
    await remove('machines', `id GLOB 'fn-m-*'
      AND ${none('sets s WHERE s.machine_id = machines.id AND s.deleted = 0')}
      AND ${none('machine_gyms g WHERE g.machine_id = machines.id AND g.deleted = 0')}
      AND ${none('machines m WHERE m.merged_into = machines.id AND m.deleted = 0')}`);
    await remove('exercise_gyms', `gym_id = '${HOME.id}' 
      AND exercise_id IN (SELECT exercise_id FROM sets WHERE id GLOB 'fn-set-*')
      AND ${none(`sets s JOIN workouts w ON w.id = s.workout_id
        WHERE s.exercise_id = exercise_gyms.exercise_id AND s.deleted = 0 AND w.deleted = 0 AND w.gym_id = '${HOME.id}'`)}`);
    await remove('exercises', `id GLOB 'fn-ex-*'
      AND ${none('sets s WHERE s.exercise_id = exercises.id AND s.deleted = 0')}
      AND ${none('machines m WHERE m.exercise_id = exercises.id AND m.deleted = 0')}
      AND ${none('exercise_gyms g WHERE g.exercise_id = exercises.id AND g.deleted = 0')}`);
    const [{ changed }] = await tx.all<{ changed: number }>("SELECT COUNT(*) AS changed FROM sets WHERE id GLOB 'fn-set-*' AND deleted = 0");
    return { sets, bodyWeights, changed };
  });
}
