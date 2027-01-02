// Reading earlier workouts. A part of the store.
import type { Focus } from '../core/groups';
import type { LocalDate } from '../core/types';
import { BEFORE_START } from '../core/visits';
import type { Db, SqlValue } from './db';
import { isImportWhole } from './importProgress';
import type { LoggedSet } from './store';

export interface PastWorkout {
  id: string;
  /** Also of a gym that was deleted. */
  gym_id: string | null;
  date: LocalDate;
  started_at: number;
  ended_at: number;
  /** When the time at the gym began: the arrival there, or else Start. */
  since: number;
  focus: Focus | null;
  /** Its times are made up. */
  imported: boolean;
}

/** An exercise in a workout, one for each machine it was done on. */
export interface DoneIn { workoutId: string; date: LocalDate; exerciseId: string; machineId: string | null; sets: number }

/** An exercise in a workout that is over or in progress. */
export interface LatelyDone { workoutId: string; gymId: string | null; date: LocalDate; focus: Focus | null; isOver: boolean; exerciseId: string; sets: number }

export interface Past {
  /** Workouts that are over and have a set, newest first. */
  pastWorkouts(which?: { ids?: string[]; from?: LocalDate; to?: LocalDate; limit?: number }): Promise<PastWorkout[]>;
  /** What was done, also in the workout in progress: the oldest workout first, and each in the order started. */
  doneIn(which?: { workoutIds?: string[]; exerciseId?: string }): Promise<DoneIn[]>;
  /**
   * What was done in the last workouts that say how much is usual, the newest workout first. Imported ones count only when nothing is
   * left to import, or they would look smaller than they were.
   */
  doneLately(): Promise<LatelyDone[]>;
  /** The sets of an exercise in these workouts, each workout's in the order logged. */
  setsIn(which: { workoutIds: string[]; exerciseId: string }): Promise<(LoggedSet & { workout_id: string })[]>;
}

/**
 * When the time at the gym began, for the workout `w`: the last arrival at that gym within 3 hours before Start, or else
 * Start. An arrival counts for one workout only, so not when another that started before was still going on at it. An
 * imported one never takes it, since its times are made up. A gym that was deleted still counts, or the length would
 * change with it.
 */
export const SINCE = `COALESCE((
  SELECT MAX(v.arrived_at) FROM visits v
  WHERE v.deleted = 0 AND v.gym_id = w.gym_id AND v.arrived_at > w.started_at - ${BEFORE_START} AND v.arrived_at <= w.started_at
    AND NOT EXISTS (
      SELECT 1 FROM workouts o WHERE o.deleted = 0 AND o.id <> w.id AND o.id NOT GLOB 'fn-*' AND o.started_at <= w.started_at
        AND (o.ended_at IS NULL OR o.ended_at >= v.arrived_at))
), w.started_at)`;

/** Enough for the last ones of each kind of day, and for the last weeks. */
const LATELY = 200;

export const isImported = (workoutId: string): boolean => workoutId.startsWith('fn-');

/** Joins what is asked for with AND. What is not given asks for nothing. */
function where(conditions: [sql: string, value: SqlValue | undefined][]): { sql: string; params: SqlValue[] } {
  const given = conditions.filter((one): one is [string, SqlValue] => one[1] !== undefined);
  return { sql: given.map(([sql]) => ` AND ${sql}`).join(''), params: given.map(([, value]) => value) };
}

export const readsPast = (db: Db): Past => ({
  async pastWorkouts({ ids, from, to, limit = -1 } = {}) {
    const { sql, params } = where([
      ['w.id IN (SELECT value FROM json_each(?))', ids && JSON.stringify(ids)], ['w.date >= ?', from], ['w.date <= ?', to],
    ]);
    const rows = await db.all<Omit<PastWorkout, 'imported'>>(
      // The arrivals are only looked up for the workouts asked for.
      `SELECT w.*, ${SINCE} AS since FROM (
         SELECT w.id, w.gym_id, w.date, w.started_at, w.ended_at, w.focus FROM workouts w
         WHERE w.deleted = 0 AND w.ended_at IS NOT NULL
           AND EXISTS (SELECT 1 FROM sets s WHERE s.workout_id = w.id AND s.deleted = 0)${sql}
         ORDER BY w.date DESC, w.started_at DESC, w.id DESC LIMIT ?
       ) w ORDER BY w.date DESC, w.started_at DESC, w.id DESC`, [...params, limit]);
    return rows.map((row) => ({ ...row, imported: isImported(row.id) }));
  },

  doneIn({ workoutIds, exerciseId } = {}) {
    const { sql, params } = where([
      ['w.id IN (SELECT value FROM json_each(?))', workoutIds && JSON.stringify(workoutIds)], ['s.exercise_id = ?', exerciseId],
    ]);
    return db.all<DoneIn>(
      `SELECT w.id AS workoutId, w.date, s.exercise_id AS exerciseId, s.machine_id AS machineId, COUNT(*) AS sets
       FROM sets s JOIN workouts w ON w.id = s.workout_id
       WHERE s.deleted = 0 AND w.deleted = 0${sql}
       GROUP BY w.id, s.exercise_id, s.machine_id
       ORDER BY w.date, w.started_at, w.id, MIN(s.position)`, params);
  },

  async doneLately() {
    const rows = await db.all<Omit<LatelyDone, 'isOver'> & { isOver: number }>(
      `SELECT w.id AS workoutId, w.gym_id AS gymId, w.date, w.focus, w.ended_at IS NOT NULL AS isOver, s.exercise_id AS exerciseId, COUNT(*) AS sets
       FROM (
         SELECT * FROM workouts w
         WHERE w.deleted = 0 AND (? OR w.id NOT GLOB 'fn-*') AND EXISTS (SELECT 1 FROM sets s WHERE s.workout_id = w.id AND s.deleted = 0)
         ORDER BY w.date DESC, w.started_at DESC, w.id DESC LIMIT ?
       ) w JOIN sets s ON s.workout_id = w.id
       WHERE s.deleted = 0
       GROUP BY w.id, s.exercise_id
       ORDER BY w.date DESC, w.started_at DESC, w.id DESC`, [Number(await isImportWhole(db)), LATELY]);
    return rows.map((row) => ({ ...row, isOver: row.isOver === 1 }));
  },

  setsIn: ({ workoutIds, exerciseId }) => db.all(
    `SELECT id, workout_id, exercise_id, machine_id, weight, unit, reps, seconds, logged_at FROM sets
     WHERE workout_id IN (SELECT value FROM json_each(?)) AND exercise_id = ? AND deleted = 0 ORDER BY position, logged_at`,
    [JSON.stringify(workoutIds), exerciseId]),
});
