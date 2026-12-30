// Reading earlier workouts. A part of the store.
import type { Focus } from '../core/groups';
import type { LocalDate } from '../core/types';
import type { Db, SqlValue } from './db';
import type { LoggedSet } from './store';

export interface PastWorkout {
  id: string;
  /** Also of a gym that was deleted. */
  gym_id: string | null;
  date: LocalDate;
  started_at: number;
  ended_at: number;
  focus: Focus | null;
  /** Its times are made up. */
  imported: boolean;
}

/** An exercise in a workout, one for each machine it was done on. */
export interface DoneIn { workoutId: string; date: LocalDate; exerciseId: string; machineId: string | null }

export interface Past {
  /** Workouts that are over and have a set, newest first. */
  pastWorkouts(which?: { ids?: string[]; from?: LocalDate; to?: LocalDate; limit?: number }): Promise<PastWorkout[]>;
  /** What was done, also in the workout in progress: the oldest workout first, and each in the order started. */
  doneIn(which?: { workoutIds?: string[]; exerciseId?: string }): Promise<DoneIn[]>;
  /** The sets of an exercise in these workouts, each workout's in the order logged. */
  setsIn(which: { workoutIds: string[]; exerciseId: string }): Promise<(LoggedSet & { workout_id: string })[]>;
}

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
      `SELECT w.id, w.gym_id, w.date, w.started_at, w.ended_at, w.focus FROM workouts w
       WHERE w.deleted = 0 AND w.ended_at IS NOT NULL
         AND EXISTS (SELECT 1 FROM sets s WHERE s.workout_id = w.id AND s.deleted = 0)${sql}
       ORDER BY w.date DESC, w.started_at DESC, w.id DESC LIMIT ?`, [...params, limit]);
    return rows.map((row) => ({ ...row, imported: isImported(row.id) }));
  },

  doneIn({ workoutIds, exerciseId } = {}) {
    const { sql, params } = where([
      ['w.id IN (SELECT value FROM json_each(?))', workoutIds && JSON.stringify(workoutIds)], ['s.exercise_id = ?', exerciseId],
    ]);
    return db.all<DoneIn>(
      `SELECT w.id AS workoutId, w.date, s.exercise_id AS exerciseId, s.machine_id AS machineId
       FROM sets s JOIN workouts w ON w.id = s.workout_id
       WHERE s.deleted = 0 AND w.deleted = 0${sql}
       GROUP BY w.id, s.exercise_id, s.machine_id
       ORDER BY w.date, w.started_at, w.id, MIN(s.position)`, params);
  },

  setsIn: ({ workoutIds, exerciseId }) => db.all(
    `SELECT id, workout_id, exercise_id, machine_id, weight, unit, reps, seconds, logged_at FROM sets
     WHERE workout_id IN (SELECT value FROM json_each(?)) AND exercise_id = ? AND deleted = 0 ORDER BY position, logged_at`,
    [JSON.stringify(workoutIds), exerciseId]),
});
