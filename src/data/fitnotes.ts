// Reads a backup of the FitNotes app and copies its workouts and body weights into the database.
import { addDays, toLocal } from '../core/dates';
import type { Candidate } from '../core/next';
import type { Kind, LocalDate, Measure, Unit } from '../core/types';
import { convert, roundToStep } from '../core/units';
import type { Db } from './db';
import { createStore } from './store';

/** The file is not a FitNotes backup, or is a damaged one. */
export class NotFitnotesError extends Error {}

export interface FitnotesData {
  exercises: { id: number; name: string; measure: Measure; sets: number }[];              // only those with sets
  sets: { id: number; exerciseId: number; date: LocalDate; weightLb: number; reps: number | null; seconds: number | null }[];
  bodyWeights: { id: number; date: LocalDate; time: string; value: number; unit: Unit }[];
}
export interface Match { fitnotesId: number; name: string; exerciseId: string | null; sure: boolean }

const TIMED_TYPE = 1;                            // FitNotes' exercise_type_id for a hold
const UNITS: Record<string, Unit> = { lbs: 'lb', kgs: 'kg' };

function check(good: boolean, what: string): void {
  if (!good) throw new NotFitnotesError(`Not a FitNotes backup, or a damaged one: bad ${what}`);
}

function number(value: unknown, what: string): number {
  check(Number.isFinite(value), what);
  return value as number;
}

function count(value: unknown, what: string): number {
  check(Number.isInteger(value), what);
  return value as number;
}

function day(value: unknown): LocalDate {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && addDays(value, 0) === value, 'date');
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
    // A missing table or column, or a file that is not a database.
    throw new NotFitnotesError(`Not a FitNotes backup, or a damaged one: ${(error as Error).message}`);
  }
}

export async function readFitnotes(source: Db): Promise<FitnotesData> {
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

  const exercises = new Map<number, FitnotesData['exercises'][number]>();
  const sets = logged.map((row) => {
    const exerciseId = number(row.exerciseId, 'exercise id');
    check(typeof row.name === 'string', 'exercise name');
    const timed = row.type === TIMED_TYPE;
    const exercise = exercises.get(exerciseId)
      ?? { id: exerciseId, name: row.name as string, measure: timed ? 'time' : 'reps', sets: 0 };
    exercise.sets++;
    exercises.set(exerciseId, exercise);
    return {
      id: number(row.id, 'set id'),
      exerciseId,
      date: day(row.date),
      weightLb: roundToStep(convert(number(row.kg ?? 0, 'weight'), 'kg', 'lb'), 0.5),
      reps: timed ? null : count(row.reps, 'rep count'),
      seconds: timed ? count(row.seconds, 'duration') : null,
    };
  });

  const bodyWeights = weighed.map((row) => {
    check(row.measurement !== null, 'measurement');
    check(Object.hasOwn(UNITS, String(row.unit)), 'body weight unit');
    return {
      id: number(row.id, 'body weight id'),
      date: day(row.date),
      time: timeOfDay(row.time),
      value: number(row.value, 'body weight'),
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
function words(name: string): Set<string> {
  const plain = name.toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
  const found = plain.replace(COMPOUNDS, (pair) => pair.replace(' ', '')).split(' ').filter(Boolean);
  return new Set(found.map(singular).map((word) => (word === 'dumbell' ? 'dumbbell' : word)));
}

/** Shared words divided by all distinct words of both names. */
function likeness(a: Set<string>, b: Set<string>): number {
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared === 0 ? 0 : shared / (a.size + b.size - shared);
}

export function matchExercises(data: FitnotesData, library: Candidate[]): Match[] {
  const named = [...library]
    .sort((a, b) => a.common - b.common)
    .map(({ id, name }) => ({ id, words: words(name) }));
  return data.exercises.map(({ id, name }) => {
    const own = words(name);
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

export async function importFitnotes(
  target: Db, data: FitnotesData, choices: Map<number, string | 'new' | 'skip'>, timeZone: string,
): Promise<{ sets: number; bodyWeights: number; skipped: number }> {
  // A clock at 0 makes any later edit of an imported row newer than the import. Every id is given.
  const store = createStore(target, {
    now: () => 0,
    newId: () => { throw new Error('An imported row has no id'); },
  });
  const find = async (table: string, id: string): Promise<{ deleted: number } | undefined> =>
    (await target.all<{ deleted: number }>(`SELECT deleted FROM ${table} WHERE id = ?`, [id]))[0];

  return target.transaction(async () => {
    const names = new Map<number, string>();
    for (const { id, name } of data.exercises) {
      names.set(id, name);
      const choice = choices.get(id);
      if (choice === undefined) throw new Error(`No choice for "${name}"`);
      if (choice === 'skip' || choice === 'new') continue;
      if (!await store.get('exercises', choice)) throw new Error(`No exercise ${choice}, chosen for "${name}"`);
    }

    /** The exercise a set goes to, adding it if it is a new one. */
    async function exerciseFor(fitnotesId: number): Promise<string> {
      const choice = choices.get(fitnotesId)!;
      if (choice !== 'new') return choice;
      const id = `fn-ex-${fitnotesId}`;
      const found = await find('exercises', id);
      if (found?.deleted) {
        throw new Error(`The exercise added for "${names.get(fitnotesId)}" was deleted. Choose another for it.`);
      }
      if (!found) {
        const { name, measure } = data.exercises.find((e) => e.id === fitnotesId)!;
        await store.put('exercises', { id, name, measure, kind: 'other', everywhere: 1, custom: 1 });
      }
      return id;
    }

    const machines = new Map<string, string>();
    async function machineFor(exerciseId: string): Promise<string | null> {
      // The kind as it is now: the owner may have changed that of an exercise added earlier.
      const { kind } = (await store.get<{ kind: Kind }>('exercises', exerciseId))!;
      if (kind !== 'machine' && kind !== 'cable') return null;
      let machineId = machines.get(exerciseId);
      if (machineId !== undefined) return machineId;

      machineId = `fn-m-${exerciseId}`;
      const found = await find('machines', machineId);
      if (!found) await store.put('machines', { id: machineId, exercise_id: exerciseId });
      else if (found.deleted) {
        // Merged into another machine: follow the sets imported before.
        const [moved] = await target.all<{ id: string }>(
          `SELECT m.id FROM sets s JOIN machines m ON m.id = s.machine_id
           WHERE s.exercise_id = ? AND s.id LIKE 'fn-set-%' AND s.deleted = 0 AND m.deleted = 0
           GROUP BY m.id ORDER BY COUNT(*) DESC, m.rowid LIMIT 1`,
          [exerciseId]);
        if (moved) machineId = moved.id;
        else {
          // Just newer than the deletion, so that syncing cannot bring the deletion back.
          await target.run('UPDATE machines SET deleted = 0, updated_at = updated_at + 1, dirty = 1 WHERE id = ?',
            [machineId]);
        }
      }
      machines.set(exerciseId, machineId);
      return machineId;
    }

    const days = new Map<LocalDate, FitnotesData['sets']>();
    for (const set of [...data.sets].sort((a, b) => a.id - b.id)) {
      const sameDay = days.get(set.date);
      if (sameDay) sameDay.push(set);
      else days.set(set.date, [set]);
    }

    const added = { sets: 0, bodyWeights: 0, skipped: 0 };
    for (const [date, sets] of days) {
      const noon = moment(date, '12:00', timeZone);
      const workoutId = `fn-w-${date}`;
      // Sets added to a deleted day would never be seen.
      const dayDeleted = Boolean((await find('workouts', workoutId))?.deleted);
      let position = -1;
      for (const set of sets) {
        const id = `fn-set-${set.id}`;
        const skipped = choices.get(set.exerciseId) === 'skip';
        if (skipped) added.skipped++;
        const [present] = await target.all<{ position: number }>('SELECT position FROM sets WHERE id = ?', [id]);
        // A set already there keeps its place; one added by a later backup goes after it.
        position = present ? present.position : position + 1;
        if (present || skipped) continue;
        if (dayDeleted) {
          added.skipped++;
          continue;
        }

        const exerciseId = await exerciseFor(set.exerciseId);
        // Sets reordered or added by hand since an earlier import may hold this place.
        const [{ taken, highest }] = await target.all<{ taken: number | null; highest: number }>(
          'SELECT MAX(position = ?) AS taken, MAX(position) AS highest FROM sets WHERE workout_id = ?',
          [position, workoutId]);
        if (taken) position = highest + 1;
        if (!await find('workouts', workoutId)) {
          await store.put('workouts', {
            id: workoutId, gym_id: null, date, started_at: noon, ended_at: noon + sets.length - 1,
          });
        }
        // A workout already there keeps its ended_at, so a set added later can be logged just after it.
        await store.put('sets', {
          id, workout_id: workoutId, exercise_id: exerciseId, machine_id: await machineFor(exerciseId), position,
          weight: set.weightLb, unit: 'lb', reps: set.reps, seconds: set.seconds,
          suggested_reps: null, logged_at: noon + position,
        });
        added.sets++;
      }
    }

    for (const { id, date, time, value, unit } of data.bodyWeights) {
      const rowId = `fn-bw-${id}`;
      if (await find('body_weights', rowId)) continue;
      await store.put('body_weights', {
        id: rowId, date, measured_at: moment(date, time, timeZone), value, unit,
      });
      added.bodyWeights++;
    }
    return added;
  });
}
