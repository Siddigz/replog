import type { Candidate, DoneExercise } from '../core/next';
import type { PastSession } from '../core/suggest';
import type { Kind, LocalDate, Unit } from '../core/types';
import { convert } from '../core/units';
import library from '../library/exercises.json';
import type { Db, SqlValue } from './db';
import { TABLES } from './schema';
import { columnsOf, hasOneMeasure, isValid } from './values';

export interface LogSet {
  workoutId: string;
  exerciseId: string;
  machineId: string | null;
  weight: number;
  unit: Unit;
  reps: number | null;               // null for a timed set
  seconds: number | null;            // null for a set counted in reps
  suggestedReps: number | null;
}

export interface OpenWorkout { id: string; gym_id: string | null; started_at: number; last_set_at: number | null }

export interface WorkoutStart { id: string; date: LocalDate; started_at: number; imported: boolean }

export interface Store {
  /** Inserts, or updates the given columns. A deleted row comes back unless `deleted` is given. */
  put(table: string, row: { id?: string } & Record<string, SqlValue>): Promise<string>;
  remove(table: string, id: string): Promise<void>;                                        // marks deleted
  get<T>(table: string, id: string): Promise<T | null>;                                    // null when deleted
  openWorkout(): Promise<OpenWorkout | null>;
  logSet(set: LogSet): Promise<string>;
  /** A machine or cable exercise needs a machine. Leave out the workout in progress to keep its plan. */
  history(
    of: { exerciseId: string; machineId: string | null; exceptWorkoutId?: string }, unit: Unit,
  ): Promise<PastSession[]>;
  holds(of: { exerciseId: string; exceptWorkoutId?: string }): Promise<{ date: LocalDate; seconds: number[] }[]>;
  /** The dates an exercise was done on, on any machine, oldest first. */
  exerciseDates(exerciseId: string, exceptWorkoutId?: string): Promise<LocalDate[]>;
  availableAt(gymId: string): Promise<Candidate[]>;
  candidates(): Promise<Candidate[]>;                                                      // every exercise
  /** Workouts with a set, oldest first. An imported one has no real start time. */
  workoutStarts(): Promise<WorkoutStart[]>;
  done(since: LocalDate): Promise<DoneExercise[]>;
  mergeMachines(from: string, into: string): Promise<void>;
  seedLibrary(): Promise<void>;               // adds missing library exercises, never overwrites edits
}

interface SetRow {
  workout_id: string;
  date: LocalDate;
  weight: number | null;
  unit: Unit | null;
  reps: number;
  seconds: number;
  suggested_reps: number | null;
}

/** Machines and cable stations differ in weight, so each one has its own history. */
const usesMachines = (kind: Kind | undefined): boolean => kind === 'machine' || kind === 'cable';

// Names go into the SQL text, so only names from the schema are let through.
function checkTable(table: string): void {
  if (!TABLES.includes(table)) throw new Error(`Unknown table: ${table}`);
}

export function createStore(db: Db, deps: { now(): number; newId(): string }): Store {
  /** As `put`, with the time of the change given. */
  async function write(
    table: string, row: { id?: string } & Record<string, SqlValue>, updatedAt: number,
  ): Promise<string> {
    checkTable(table);
    const known = await columnsOf(db, table);
    // `dirty` is set here, whatever is given.
    const unknown = Object.keys(row).find((column) => column !== 'dirty' && !known.some(({ name }) => name === column));
    if (unknown !== undefined) throw new Error(`Unknown column: ${table}.${unknown}`);

    return db.transaction(async () => {
      const id = row.id ?? deps.newId();
      const values: Record<string, SqlValue> = { deleted: 0, ...row, id, updated_at: updatedAt, dirty: 1 };
      for (const column of known) {
        if (Object.hasOwn(values, column.name) && !isValid(table, column, values[column.name])) {
          const value = values[column.name];
          const shown = typeof value === 'string' ? JSON.stringify(value) : String(value);
          throw new Error(`Bad value for ${table}.${column.name}: ${shown}`);
        }
      }
      const columns = Object.keys(values).map((column) => `"${column}"`);
      const params = Object.values(values);
      const [held] = await db.all<Record<string, SqlValue>>(`SELECT * FROM "${table}" WHERE id = ?`, [id]);
      // An update may give only some columns, so the row is checked as it will be.
      if (table === 'sets' && !hasOneMeasure({ reps: null, seconds: null, ...held, ...values })) {
        throw new Error('A set has either reps or seconds');
      }
      if (held) {
        const changes = columns.map((column) => `${column} = ?`).join(', ');
        await db.run(`UPDATE "${table}" SET ${changes} WHERE id = ?`, [...params, id]);
      } else {
        const marks = columns.map(() => '?').join(', ');
        await db.run(`INSERT INTO "${table}" (${columns.join(', ')}) VALUES (${marks})`, params);
      }
      return id;
    });
  }

  const put = (table: string, row: { id?: string } & Record<string, SqlValue>): Promise<string> =>
    write(table, row, deps.now());

  async function get<T>(table: string, id: string): Promise<T | null> {
    checkTable(table);
    const [row] = await db.all<T>(`SELECT * FROM "${table}" WHERE id = ? AND deleted = 0`, [id]);
    return row ?? null;
  }

  async function remove(table: string, id: string): Promise<void> {
    checkTable(table);
    await db.run(`UPDATE "${table}" SET deleted = 1, updated_at = ?, dirty = 1 WHERE id = ?`, [deps.now(), id]);
  }

  /** The unnamed machine for an exercise at a gym; with no gym, one that is in no gym. */
  async function unnamedMachine(exerciseId: string, gymId: string | null): Promise<string | null> {
    const atGym = 'SELECT 1 FROM machine_gyms g WHERE g.machine_id = m.id AND g.deleted = 0';
    const where = gymId === null ? `NOT EXISTS (${atGym})` : `EXISTS (${atGym} AND g.gym_id = ?)`;
    const [machine] = await db.all<{ id: string }>(
      `SELECT m.id FROM machines m
       WHERE m.exercise_id = ? AND m.name IS NULL AND m.deleted = 0 AND ${where}
       ORDER BY m.id LIMIT 1`,
      gymId === null ? [exerciseId] : [exerciseId, gymId]);
    return machine?.id ?? null;
  }

  /** Puts a machine in a gym, bringing back a removed link before making a new one. */
  async function linkMachine(machineId: string, gymId: string): Promise<void> {
    const [link] = await db.all<{ id: string; deleted: number }>(
      'SELECT id, deleted FROM machine_gyms WHERE machine_id = ? AND gym_id = ? ORDER BY deleted LIMIT 1',
      [machineId, gymId]);
    if (!link) await put('machine_gyms', { machine_id: machineId, gym_id: gymId });
    else if (link.deleted) await put('machine_gyms', { id: link.id });
  }

  /** Marks an exercise as available at a gym, undoing a hiding. */
  async function makeAvailable(exerciseId: string, gymId: string): Promise<void> {
    const links = await db.all<{ id: string; available: number; deleted: number }>(
      'SELECT id, available, deleted FROM exercise_gyms WHERE exercise_id = ? AND gym_id = ? ORDER BY deleted',
      [exerciseId, gymId]);
    const live = links.filter((link) => !link.deleted);
    if (live.length === 0) {
      await put('exercise_gyms', {
        id: links[0]?.id ?? deps.newId(), exercise_id: exerciseId, gym_id: gymId, available: 1,
      });
    }
    for (const link of live) {
      if (!link.available) await put('exercise_gyms', { id: link.id, available: 1 });
    }
  }

  /** The sets of an exercise, one group for each workout, oldest first. */
  async function workoutSets(
    { exerciseId, exceptWorkoutId = null }: { exerciseId: string; exceptWorkoutId?: string | null },
    condition: string, params: SqlValue[] = [],
  ): Promise<SetRow[][]> {
    const rows = await db.all<SetRow>(
      `SELECT s.workout_id, w.date, s.weight, s.unit, s.reps, s.seconds, s.suggested_reps
       FROM sets s JOIN workouts w ON w.id = s.workout_id
       WHERE s.exercise_id = ? AND s.deleted = 0 AND w.deleted = 0 AND w.id IS NOT ? AND ${condition}
       ORDER BY w.date, w.started_at, w.id, s.position, s.logged_at`,
      [exerciseId, exceptWorkoutId, ...params]);
    const groups: SetRow[][] = [];
    for (const row of rows) {
      const group = groups.at(-1);
      if (group && group[0].workout_id === row.workout_id) group.push(row);
      else groups.push([row]);
    }
    return groups;
  }

  async function exercisesWhere(condition: string, params: SqlValue[] = []): Promise<Candidate[]> {
    const rows = await db.all<{
      id: string; name: string; primary_muscles: string; secondary_muscles: string; common: number;
    }>(
      `SELECT e.id, e.name, e.primary_muscles, e.secondary_muscles, e.common FROM exercises e
       WHERE e.deleted = 0 AND ${condition}
       ORDER BY e.common, e.name`,
      params);
    return rows.map(({ id, name, primary_muscles, secondary_muscles, common }) => ({
      id, name, primary: JSON.parse(primary_muscles), secondary: JSON.parse(secondary_muscles), common,
    }));
  }

  return {
    put,
    get,
    remove,

    async openWorkout() {
      const [workout] = await db.all<OpenWorkout>(
        `SELECT w.id, w.gym_id, w.started_at,
           (SELECT MAX(s.logged_at) FROM sets s WHERE s.workout_id = w.id AND s.deleted = 0) AS last_set_at
         FROM workouts w WHERE w.ended_at IS NULL AND w.deleted = 0
         ORDER BY w.started_at DESC LIMIT 1`);
      return workout ?? null;
    },

    logSet(set) {
      return db.transaction(async () => {
        if (!hasOneMeasure(set)) {
          throw new Error('A set has either reps or seconds');
        }
        const workout = await get<{ gym_id: string | null }>('workouts', set.workoutId);
        if (!workout) throw new Error(`No workout ${set.workoutId}`);
        const exercise = await get<{ kind: Kind }>('exercises', set.exerciseId);
        if (!exercise) throw new Error(`No exercise ${set.exerciseId}`);
        const gymId = workout.gym_id;

        let machineId = set.machineId;
        if (machineId !== null) {
          const machine = await get<{ exercise_id: string }>('machines', machineId);
          if (machine?.exercise_id !== set.exerciseId) {
            throw new Error(`No machine ${machineId} for exercise ${set.exerciseId}`);
          }
        } else if (usesMachines(exercise.kind)) {
          machineId = await unnamedMachine(set.exerciseId, gymId)
            ?? await put('machines', { exercise_id: set.exerciseId });
        }
        if (gymId !== null) {
          if (machineId !== null) await linkMachine(machineId, gymId);
          await makeAvailable(set.exerciseId, gymId);
        }

        const [{ position }] = await db.all<{ position: number }>(
          'SELECT COALESCE(MAX(position) + 1, 0) AS position FROM sets WHERE workout_id = ?', [set.workoutId]);
        return put('sets', {
          workout_id: set.workoutId, exercise_id: set.exerciseId, machine_id: machineId, position,
          weight: set.weight, unit: set.unit, reps: set.reps, seconds: set.seconds,
          suggested_reps: set.suggestedReps, logged_at: deps.now(),
        });
      });
    },

    async history(of, unit) {
      const { exerciseId, machineId } = of;
      const exercise = await get<{ kind: Kind }>('exercises', exerciseId);
      if (usesMachines(exercise?.kind) && machineId === null) {
        throw new Error(`The history of ${exerciseId} needs a machine`);
      }
      const repSets = 's.reps IS NOT NULL AND s.seconds IS NULL';
      const sessions = usesMachines(exercise?.kind)
        ? await workoutSets(of,
          `${repSets} AND s.machine_id = ?
           AND NOT EXISTS (SELECT 1 FROM machines m WHERE m.id = s.machine_id AND m.deleted = 1)`,
          [machineId])
        : await workoutSets(of, repSets);
      return sessions.map((sets) => ({
        date: sets[0].date,
        sets: sets.map((set) => ({
          weight: convert(set.weight ?? 0, set.unit ?? unit, unit),
          reps: set.reps,
          suggestedReps: set.suggested_reps,
          ...(set.unit !== null && set.unit !== unit && { converted: true as const }),
        })),
      }));
    },

    async holds(of) {
      const sessions = await workoutSets(of, 's.seconds IS NOT NULL');
      return sessions.map((sets) => ({ date: sets[0].date, seconds: sets.map((set) => set.seconds) }));
    },

    async exerciseDates(exerciseId, exceptWorkoutId) {
      // A set of 0 reps or 0 seconds trains nothing, so it does not end a break.
      const rows = await db.all<{ date: LocalDate }>(
        `SELECT DISTINCT w.date FROM sets s JOIN workouts w ON w.id = s.workout_id
         WHERE s.exercise_id = ? AND s.deleted = 0 AND w.deleted = 0 AND w.id IS NOT ?
           AND (s.reps > 0 OR s.seconds > 0)
         ORDER BY w.date`,
        [exerciseId, exceptWorkoutId ?? null]);
      return rows.map((row) => row.date);
    },

    availableAt(gymId) {
      const link = 'SELECT 1 FROM exercise_gyms g WHERE g.exercise_id = e.id AND g.gym_id = ? AND g.deleted = 0';
      return exercisesWhere(
        `(e.everywhere = 1 OR EXISTS (${link} AND g.available = 1))
         AND NOT EXISTS (${link} AND g.available = 0)`,
        [gymId, gymId]);
    },

    candidates: () => exercisesWhere('1'),

    async workoutStarts() {
      const rows = await db.all<Omit<WorkoutStart, 'imported'>>(
        `SELECT w.id, w.date, w.started_at FROM workouts w
         WHERE w.deleted = 0 AND EXISTS (SELECT 1 FROM sets s WHERE s.workout_id = w.id AND s.deleted = 0)
         ORDER BY w.date, w.started_at, w.id`);
      return rows.map((row) => ({ ...row, imported: row.id.startsWith('fn-') }));
    },

    done(since) {
      return db.all<DoneExercise>(
        `SELECT s.exercise_id AS exerciseId, w.date, COUNT(*) AS sets
         FROM sets s JOIN workouts w ON w.id = s.workout_id
         WHERE s.deleted = 0 AND w.deleted = 0 AND w.date >= ?
         GROUP BY s.exercise_id, w.date
         ORDER BY w.date, s.exercise_id`,
        [since]);
    },

    mergeMachines(from, into) {
      return db.transaction(async () => {
        if (from === into) throw new Error('A machine cannot be merged into itself');
        const machine = async (id: string) => {
          const found = await get<{ exercise_id: string }>('machines', id);
          if (!found) throw new Error(`No machine ${id}`);
          return found;
        };
        if ((await machine(from)).exercise_id !== (await machine(into)).exercise_id) {
          throw new Error('Machines of different exercises cannot be merged');
        }

        await db.run('UPDATE sets SET machine_id = ?, updated_at = ?, dirty = 1 WHERE machine_id = ?',
          [into, deps.now(), from]);
        const links = await db.all<{ id: string; gym_id: string }>(
          'SELECT id, gym_id FROM machine_gyms WHERE machine_id = ? AND deleted = 0', [from]);
        for (const link of links) {
          await linkMachine(into, link.gym_id);
          await remove('machine_gyms', link.id);
        }
        await put('machines', { id: from, deleted: 1 });
      });
    },

    seedLibrary() {
      return db.transaction(async () => {
        // Deleted rows count as present, so that a deletion stays.
        const present = new Set((await db.all<{ id: string }>('SELECT id FROM exercises')).map((row) => row.id));
        for (const exercise of library) {
          if (present.has(exercise.id)) continue;
          // Older than any edit, so that restoring a backup brings the owner's changes back.
          await write('exercises', {
            ...exercise,
            primary_muscles: JSON.stringify(exercise.primary_muscles),
            secondary_muscles: JSON.stringify(exercise.secondary_muscles),
            everywhere: exercise.everywhere ? 1 : 0,
          }, 0);
        }
      });
    },
  };
}
