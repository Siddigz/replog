import type { Candidate, DoneExercise } from '../core/next';
import { shareMuscle } from '../core/suggest';
import type { PastSession } from '../core/suggest';
import type { Kind, LocalDate, Muscle, Unit } from '../core/types';
import { convert } from '../core/units';
import library from '../library/exercises.json';
import type { Db, SqlValue } from './db';
import { lastSetTimes, machineGroups } from './machines';
import type { Machine, MachineGroup } from './machines';
import { TABLES } from './schema';
import { columnsOf, isValid, pairId, problemWith } from './values';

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

export type MachineChoice = Omit<Machine, 'exercise_id' | 'merged_into' | 'deleted'>;

export interface WorkoutStart { id: string; date: LocalDate; started_at: number; imported: boolean }

export interface Store {
  /** Inserts, or updates the given columns. A deleted row comes back unless `deleted` is given. */
  put(table: string, row: { id?: string } & Record<string, SqlValue>): Promise<string>;
  remove(table: string, id: string): Promise<void>;                                        // marks deleted
  get<T>(table: string, id: string): Promise<T | null>;                                    // null when deleted
  list<T>(table: string): Promise<T[]>;                                                    // not deleted, in the order added
  /** Saves all of the work or none of it. Inside, use only the store it is given. */
  transaction<T>(work: (store: Store) => Promise<T>): Promise<T>;
  openWorkout(): Promise<OpenWorkout | null>;                                              // the newest one
  openWorkouts(): Promise<OpenWorkout[]>;                                                  // newest first
  logSet(set: LogSet): Promise<string>;
  /** A machine or cable exercise needs a machine. Leave out the workout in progress to keep its plan. */
  history(
    of: { exerciseId: string; machineId: string | null; exceptWorkoutId?: string }, unit: Unit,
  ): Promise<PastSession[]>;
  /**
   * The last session of an exercise on the other machine used last, for a first guess. Null if there is none,
   * or if the exercise uses no machines. The machine is null for one that is not added yet.
   */
  lastElsewhere(
    of: { exerciseId: string; machineId: string | null; exceptWorkoutId?: string }, unit: Unit,
  ): Promise<PastSession | null>;
  holds(of: { exerciseId: string; exceptWorkoutId?: string }): Promise<{ date: LocalDate; seconds: number[] }[]>;
  /** The dates an exercise was done on, on any machine, oldest first. */
  exerciseDates(exerciseId: string, exceptWorkoutId?: string): Promise<LocalDate[]>;
  /**
   * The dates its main muscles were trained on, by any exercise that mainly trains one of them, oldest
   * first. Its own dates are among them. Null when it has no main muscles.
   */
  muscleDates(exerciseId: string, exceptWorkoutId?: string): Promise<LocalDate[] | null>;
  /** An exercise's machines at a gym, or those in no gym: unnamed ones first, then by name. */
  machinesAt(exerciseId: string, gymId: string | null): Promise<MachineChoice[]>;
  availableAt(gymId: string): Promise<Candidate[]>;
  /**
   * "Not at this gym": takes a machine out of a gym, and hides the exercise there when none of its machines
   * is left, or when no machine is given. Logging a set undoes it.
   */
  hideAt(exerciseId: string, machineId: string | null, gymId: string): Promise<void>;
  /** Every set counted in reps, with its date, oldest first. Takes what `history` takes. */
  setsWith(
    of: { exerciseId: string; machineId: string | null }, unit: Unit,
  ): Promise<{ weight: number; reps: number; date: LocalDate }[]>;
  candidates(): Promise<Candidate[]>;                                                      // every exercise
  /** Workouts with a set, oldest first. An imported one has no real start time. */
  workoutStarts(): Promise<WorkoutStart[]>;
  done(since: LocalDate): Promise<DoneExercise[]>;
  /** Makes two machines count as one, known by the second. */
  mergeMachines(from: string, into: string): Promise<void>;
  seedLibrary(): Promise<void>;               // adds missing library exercises, never overwrites edits
}

interface SetRow {
  workout_id: string;
  machine_id: string | null;
  date: LocalDate;
  weight: number | null;
  unit: Unit | null;
  reps: number;
  seconds: number;
  suggested_reps: number | null;
}

/** Machines and cable stations differ in weight, so each one has its own history. */
export const usesMachines = (kind: Kind | undefined): boolean => kind === 'machine' || kind === 'cable';

// Names go into the SQL text, so only names from the schema are let through.
function checkTable(table: string): void {
  if (!TABLES.includes(table)) throw new Error(`Unknown table: ${table}`);
}

const toSession = (sets: SetRow[], unit: Unit): PastSession => ({
  date: sets[0].date,
  sets: sets.map((set) => ({
    weight: convert(set.weight ?? 0, set.unit ?? unit, unit),
    reps: set.reps,
    suggestedReps: set.suggested_reps,
    ...(set.unit !== null && set.unit !== unit && { converted: true as const }),
  })),
});

interface Deps { now(): number; newId(): string }

/** The store and the steps its calls are made of. Inside a transaction they are made again from its `tx`. */
interface Steps extends Store {
  write(table: string, row: { id?: string } & Record<string, SqlValue>, updatedAt: number): Promise<string>;
  unnamedMachine(exerciseId: string, gymId: string | null): Promise<string>;
  linkMachine(machineId: string, gymId: string): Promise<void>;
  makeAvailable(exerciseId: string, gymId: string): Promise<void>;
}

export function createStore(db: Db, deps: Deps): Store {
  const { write, unnamedMachine, linkMachine, makeAvailable, ...store } = createSteps(db, deps);
  return store;
}

function createSteps(db: Db, deps: Deps): Steps {
  /** As `put`, with the time of the change given. A row already there is dated after its last change. */
  async function write(
    table: string, row: { id?: string } & Record<string, SqlValue>, updatedAt: number,
  ): Promise<string> {
    checkTable(table);
    const known = await columnsOf(db, table);
    // `dirty` is set here, whatever is given.
    const unknown = Object.keys(row).find((column) => column !== 'dirty' && !known.some(({ name }) => name === column));
    if (unknown !== undefined) throw new Error(`Unknown column: ${table}.${unknown}`);

    return db.transaction(async (tx) => {
      const id = row.id ?? pairId(table, row) ?? deps.newId();
      const [held] = await tx.all<{ updated_at: number }>(`SELECT updated_at FROM "${table}" WHERE id = ?`, [id]);
      // A new barbell exercise shows plates until the owner turns them off.
      const start: Record<string, SqlValue> =
        table === 'exercises' && !held && row.kind === 'barbell' ? { plates: 1 } : {};
      const values: Record<string, SqlValue> = {
        ...start, deleted: 0, ...row, id, dirty: 1,
        updated_at: held ? Math.max(updatedAt, held.updated_at + 1) : updatedAt,
      };
      for (const column of known) {
        if (Object.hasOwn(values, column.name) && !isValid(table, column, values[column.name])) {
          const value = values[column.name];
          const shown = typeof value === 'string' ? JSON.stringify(value) : String(value);
          throw new Error(`Bad value for ${table}.${column.name}: ${shown}`);
        }
      }
      const columns = Object.keys(values).map((column) => `"${column}"`);
      const params = Object.values(values);
      if (held) {
        const changes = columns.map((column) => `${column} = ?`).join(', ');
        await tx.run(`UPDATE "${table}" SET ${changes} WHERE id = ?`, [...params, id]);
      } else {
        const marks = columns.map(() => '?').join(', ');
        await tx.run(`INSERT INTO "${table}" (${columns.join(', ')}) VALUES (${marks})`, params);
      }
      // Only some columns may be given, so the row is checked as it has become. A problem undoes the write.
      const [saved] = await tx.all<Record<string, SqlValue>>(`SELECT * FROM "${table}" WHERE id = ?`, [id]);
      const problem = problemWith(table, saved);
      if (problem) throw new Error(`Bad row for ${table}: ${problem}`);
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

  async function list<T>(table: string): Promise<T[]> {
    checkTable(table);
    return db.all<T>(`SELECT * FROM "${table}" WHERE deleted = 0 ORDER BY rowid`);
  }

  async function remove(table: string, id: string): Promise<void> {
    checkTable(table);
    await db.transaction(async (tx) => {
      // A set logged after a machine's deletion brings it back, so one dated in the future must not count as such.
      const lastSet = table === 'machines' ? (await lastSetTimes(tx)).get(id) ?? 0 : 0;
      await tx.run(
        `UPDATE "${table}" SET deleted = 1, updated_at = MAX(?, updated_at + 1), dirty = 1 WHERE id = ?`,
        [Math.max(deps.now(), lastSet), id]);
    });
  }

  /**
   * The machine for sets logged without one, made if needed. Its id comes from the exercise and gym, so
   * that two phones make the same one. Once the owner has named or deleted it, another takes its place.
   */
  async function unnamedMachine(exerciseId: string, gymId: string | null): Promise<string> {
    const groups = await machineGroups(db, exerciseId);
    const usual = `um|${exerciseId}|${gymId ?? ''}`;
    // A merged one still takes sets, unless a deleted end machine would hide them.
    const unnamed = [...new Set(groups.values())]
      .filter(({ end }) => !end.deleted)
      .flatMap(({ machines }) => machines.filter(({ name, deleted }) => name === null && !deleted))
      .map(({ id }) => id);

    const links = await db.all<{ machine_id: string }>(
      'SELECT machine_id FROM machine_gyms WHERE gym_id = ? AND deleted = 0', [gymId]);
    // With no gym, only those made here count, so that no other machine without a gym is picked silently.
    const here = unnamed.filter((id) => (gymId === null
      ? id === usual || id.startsWith(`${usual}|`)
      : links.some((link) => link.machine_id === id)));
    if (here.length > 0) return here.reduce((lowest, id) => (id < lowest ? id : lowest));

    if (unnamed.includes(usual)) return usual;            // taken out of this gym earlier
    if (groups.has(usual)) return put('machines', { id: `${usual}|${deps.newId()}`, exercise_id: exerciseId });
    // Older than any edit, so that a phone that is out of date cannot blank a machine the owner has named or merged.
    return write('machines', { id: usual, exercise_id: exerciseId }, 0);
  }

  /** Puts a machine in a gym, bringing back a removed link. */
  async function linkMachine(machineId: string, gymId: string): Promise<void> {
    const link = { machine_id: machineId, gym_id: gymId };
    if (!await get('machine_gyms', pairId('machine_gyms', link)!)) await put('machine_gyms', link);
  }

  /** Marks an exercise as available at a gym, undoing a hiding. */
  async function makeAvailable(exerciseId: string, gymId: string): Promise<void> {
    const link = { exercise_id: exerciseId, gym_id: gymId };
    const held = await get<{ available: number }>('exercise_gyms', pairId('exercise_gyms', link)!);
    if (!held?.available) await put('exercise_gyms', { ...link, available: 1 });
  }

  /** The sets of an exercise, one group for each workout, oldest first. */
  async function workoutSets(
    { exerciseId, exceptWorkoutId = null }: { exerciseId: string; exceptWorkoutId?: string | null },
    condition: string, params: SqlValue[] = [],
  ): Promise<SetRow[][]> {
    const rows = await db.all<SetRow>(
      `SELECT s.workout_id, s.machine_id, w.date, s.weight, s.unit, s.reps, s.seconds, s.suggested_reps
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

  /** The dates any of the exercises was done on, oldest first. */
  async function datesOf(exerciseIds: string[], exceptWorkoutId: string | null): Promise<LocalDate[]> {
    // A set of 0 reps or 0 seconds trains nothing, so it does not end a break.
    const rows = await db.all<{ date: LocalDate }>(
      `SELECT DISTINCT w.date FROM sets s JOIN workouts w ON w.id = s.workout_id
       WHERE s.exercise_id IN (SELECT value FROM json_each(?))
         AND s.deleted = 0 AND w.deleted = 0 AND w.id IS NOT ? AND (s.reps > 0 OR s.seconds > 0)
       ORDER BY w.date`,
      [JSON.stringify(exerciseIds), exceptWorkoutId]);
    return rows.map((row) => row.date);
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

  const history: Store['history'] = async (of, unit) => {
    const { exerciseId, machineId } = of;
    const exercise = await get<{ kind: Kind }>('exercises', exerciseId);
    if (usesMachines(exercise?.kind) && machineId === null) {
      throw new Error(`The history of ${exerciseId} needs a machine`);
    }
    let condition = 's.reps IS NOT NULL AND s.seconds IS NULL';
    let machineIds: string[] = [];
    if (machineId !== null && usesMachines(exercise?.kind)) {
      const group = (await machineGroups(db, exerciseId)).get(machineId);
      if (group?.end.deleted) return [];
      machineIds = group?.machines.map(({ id }) => id) ?? [machineId];
      condition += ` AND s.machine_id IN (${machineIds.map(() => '?').join(', ')})`;
    }
    const sessions = await workoutSets(of, condition, machineIds);
    return sessions.map((sets) => toSession(sets, unit));
  };

  const machinesAt: Store['machinesAt'] = async (exerciseId, gymId) => {
    const groups = await machineGroups(db, exerciseId);
    const links = await db.all<{ machine_id: string; gym_id: string; gym_deleted: number | null }>(
      `SELECT l.machine_id, l.gym_id, g.deleted AS gym_deleted FROM machine_gyms l
       JOIN machines m ON m.id = l.machine_id
       LEFT JOIN gyms g ON g.id = l.gym_id
       WHERE m.exercise_id = ? AND l.deleted = 0`,
      [exerciseId]);
    const isHere = ({ machines }: MachineGroup): boolean => {
      const own = links.filter((link) => machines.some(({ id }) => id === link.machine_id));
      // A machine whose gyms were all deleted would otherwise not be listed anywhere.
      return gymId === null ? own.every((link) => link.gym_deleted) : own.some((link) => link.gym_id === gymId);
    };
    return [...new Set(groups.values())]
      .filter((group) => !group.end.deleted && isHere(group))
      .map(({ end: { exercise_id, merged_into, deleted, ...choice } }) => choice)
      .sort((a, b) => Number(a.name !== null) - Number(b.name !== null)
        || (a.name ?? '').localeCompare(b.name ?? '', 'en')
        || (a.id < b.id ? -1 : 1));
  };

  const openWorkouts = (): Promise<OpenWorkout[]> => db.all<OpenWorkout>(
    `SELECT w.id, w.gym_id, w.started_at,
       (SELECT MAX(s.logged_at) FROM sets s WHERE s.workout_id = w.id AND s.deleted = 0) AS last_set_at
     FROM workouts w WHERE w.ended_at IS NULL AND w.deleted = 0
     ORDER BY w.started_at DESC`);

  return {
    write,
    unnamedMachine,
    linkMachine,
    makeAvailable,
    put,
    get,
    list,
    remove,
    transaction: (work) => db.transaction((tx) => work(createStore(tx, deps))),

    openWorkouts,
    openWorkout: async () => (await openWorkouts())[0] ?? null,

    logSet(set) {
      return db.transaction(async (tx) => {
        const { get, put, unnamedMachine, linkMachine, makeAvailable } = createSteps(tx, deps);
        const workout = await get<{ gym_id: string | null }>('workouts', set.workoutId);
        if (!workout) throw new Error(`No workout ${set.workoutId}`);
        const exercise = await get<{ kind: Kind }>('exercises', set.exerciseId);
        if (!exercise) throw new Error(`No exercise ${set.exerciseId}`);
        const gymId = workout.gym_id;

        let machineId = set.machineId;
        if (machineId !== null) {
          const group = (await machineGroups(tx, set.exerciseId)).get(machineId);
          if (!group || group.end.deleted) {
            throw new Error(`No machine ${machineId} for exercise ${set.exerciseId}`);
          }
        } else if (usesMachines(exercise.kind)) {
          machineId = await unnamedMachine(set.exerciseId, gymId);
        }
        if (gymId !== null) {
          if (machineId !== null) await linkMachine(machineId, gymId);
          await makeAvailable(set.exerciseId, gymId);
        }

        const [{ position }] = await tx.all<{ position: number }>(
          'SELECT COALESCE(MAX(position) + 1, 0) AS position FROM sets WHERE workout_id = ?', [set.workoutId]);
        return put('sets', {
          workout_id: set.workoutId, exercise_id: set.exerciseId, machine_id: machineId, position,
          weight: set.weight, unit: set.unit, reps: set.reps, seconds: set.seconds,
          suggested_reps: set.suggestedReps, logged_at: deps.now(),
        });
      });
    },

    history,
    machinesAt,

    async lastElsewhere(of, unit) {
      const exercise = await get<{ kind: Kind }>('exercises', of.exerciseId);
      if (!usesMachines(exercise?.kind)) return null;
      const groups = await machineGroups(db, of.exerciseId);
      const isDeleted = (id: string | null): boolean => id !== null && groups.get(id)?.end.deleted === 1;
      const endOf = (id: string | null): string | null => (id === null ? null : groups.get(id)?.end.id ?? id);
      if (isDeleted(of.machineId)) return null;

      const sessions = await workoutSets(of, 's.reps > 0 AND s.seconds IS NULL AND s.machine_id IS NOT NULL');
      const others = sessions.flat()
        .filter((set) => !isDeleted(set.machine_id) && endOf(set.machine_id) !== endOf(of.machineId));
      const last = others.at(-1);
      if (!last) return null;
      return toSession(others.filter(
        (set) => set.workout_id === last.workout_id && endOf(set.machine_id) === endOf(last.machine_id)), unit);
    },

    async holds(of) {
      const sessions = await workoutSets(of, 's.seconds IS NOT NULL');
      return sessions.map((sets) => ({ date: sets[0].date, seconds: sets.map((set) => set.seconds) }));
    },

    exerciseDates: (exerciseId, exceptWorkoutId) => datesOf([exerciseId], exceptWorkoutId ?? null),

    async muscleDates(exerciseId, exceptWorkoutId) {
      // Deleted exercises count too: the muscle was trained all the same.
      const rows = await db.all<{ id: string; primary_muscles: string }>('SELECT id, primary_muscles FROM exercises');
      const muscles = new Map(rows.map((row) => [row.id, JSON.parse(row.primary_muscles) as Muscle[]]));
      const own = muscles.get(exerciseId) ?? [];
      if (own.length === 0) return null;
      const trainers = [...muscles].filter(([, primary]) => shareMuscle(own, primary)).map(([id]) => id);
      return datesOf(trainers, exceptWorkoutId ?? null);
    },

    availableAt(gymId) {
      const link = 'SELECT 1 FROM exercise_gyms g WHERE g.exercise_id = e.id AND g.gym_id = ? AND g.deleted = 0';
      return exercisesWhere(
        `(e.everywhere = 1 OR EXISTS (${link} AND g.available = 1))
         AND NOT EXISTS (${link} AND g.available = 0)`,
        [gymId, gymId]);
    },

    hideAt(exerciseId, machineId, gymId) {
      return db.transaction(async (tx) => {
        const { get, put, remove, machinesAt } = createSteps(tx, deps);
        if (machineId !== null) {
          const group = (await machineGroups(tx, exerciseId)).get(machineId);
          if (!group) throw new Error(`No machine ${machineId} for exercise ${exerciseId}`);
          for (const { id } of group.machines) {
            const linkId = pairId('machine_gyms', { machine_id: id, gym_id: gymId })!;
            if (await get('machine_gyms', linkId)) await remove('machine_gyms', linkId);
          }
          if ((await machinesAt(exerciseId, gymId)).length > 0) return;
        }
        await put('exercise_gyms', { exercise_id: exerciseId, gym_id: gymId, available: 0 });
      });
    },

    async setsWith(of, unit) {
      const sessions = await history(of, unit);
      return sessions.flatMap(({ date, sets }) => sets.map(({ weight, reps }) => ({ weight, reps, date })));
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
      return db.transaction(async (tx) => {
        const { get, put } = createSteps(tx, deps);
        if (from === into) throw new Error('A machine cannot be merged into itself');
        const machine = async (id: string) => {
          const found = await get<{ exercise_id: string }>('machines', id);
          if (!found) throw new Error(`No machine ${id}`);
          return found;
        };
        const { exercise_id: exerciseId } = await machine(into);
        if ((await machine(from)).exercise_id !== exerciseId) {
          throw new Error('Machines of different exercises cannot be merged');
        }
        // Joining a machine that was itself merged into a deleted one would hide the sets.
        if ((await machineGroups(tx, exerciseId)).get(into)!.end.deleted) throw new Error(`No machine ${into}`);

        await put('machines', { id: from, merged_into: into });
      });
    },

    seedLibrary() {
      return db.transaction(async (tx) => {
        const { write } = createSteps(tx, deps);
        // Deleted rows count as present, so that a deletion stays.
        const present = new Set((await tx.all<{ id: string }>('SELECT id FROM exercises')).map((row) => row.id));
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
