import { HOME, gymName, isHome } from '../core/home';
import { byName } from '../core/names';
import type { Candidate, DoneExercise } from '../core/next';
import type { MachineSetup } from '../core/setup';
import { shareMuscle } from '../core/suggest';
import type { PastSession } from '../core/suggest';
import type { Kind, LocalDate, Muscle, Unit } from '../core/types';
import { convert } from '../core/units';
import { closeStale } from '../core/visits';
import library from '../library/exercises.json';
import type { Db, SqlValue } from './db';
import { lastSetTimes, machineGroups, setupOf } from './machines';
import type { Machine, MachineGroup } from './machines';
import { SINCE, isImported, readsPast } from './past';
import type { Past } from './past';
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
  /** For the machine that the set makes, if it makes one. */
  start?: MachineSetup;
}

/** `revised` counts its corrections, and is missing before the first one. */
type LibraryExercise = (typeof library)[number] & { revised?: number };

export interface OpenWorkout { id: string; gym_id: string | null; started_at: number; last_set_at: number | null }

export type MachineChoice = Omit<Machine, 'exercise_id' | 'model' | 'merged_into' | 'deleted'>;

/** A set, as it was logged. */
export interface LoggedSet {
  id: string;
  exercise_id: string;
  machine_id: string | null;
  weight: number | null;
  unit: Unit | null;
  reps: number | null;
  seconds: number | null;
  logged_at: number | null;
}

/** What a machine is called and where it is. Merged machines share one, with the id of the one they count as. */
/** `inFile` is what an imported one was called in the file, where that is another name. */
export interface MachineName { id: string; name: string | null; gyms: string[]; deleted: boolean; inFile?: string }

/** A row that "Not at this gym" changed. */
export interface HiddenRow {
  table: 'machine_gyms' | 'exercise_gyms';
  id: string;
  /** A row dated otherwise was changed since. */
  updatedAt: number;
  /** Null when there was none. */
  /** With its date when an import put it at Home only, which the date tells. */
  before: { available?: number; updated_at?: number } | null;
}

export interface WorkoutStart { id: string; date: LocalDate; started_at: number; imported: boolean }

export interface Store extends Past {
  /** Inserts, or updates the given columns. A deleted row comes back unless `deleted` is given. */
  put(table: string, row: { id?: string } & Record<string, SqlValue>): Promise<string>;
  remove(table: string, id: string): Promise<void>;                                        // marks deleted
  get<T>(table: string, id: string): Promise<T | null>;                                    // null when deleted
  list<T>(table: string): Promise<T[]>;                                                    // not deleted, in the order added
  listDeleted<T>(table: string): Promise<T[]>;
  /** Saves all of the work or none of it. Inside, use only the store it is given. */
  transaction<T>(work: (store: Store) => Promise<T>): Promise<T>;
  openWorkout(): Promise<OpenWorkout | null>;                                              // the newest one
  /** The gym of a workout, or null when that was deleted. It counts as no gym until it comes back. */
  gymOf(workoutId: string): Promise<string | null>;
  openWorkouts(): Promise<OpenWorkout[]>;                                                  // newest first
  logSet(set: LogSet): Promise<string>;
  /**
   * Corrects the gym of a whole workout. Sets on an unnamed machine go to the one at the new gym, and those on a named
   * machine stay on it. What the workout alone added to the old gym is taken back.
   */
  moveWorkout(workoutId: string, gymId: string | null): Promise<void>;
  /**
   * A machine or cable exercise needs a machine. Leave out the workout in progress to keep its plan. For what was known
   * at an earlier workout, give that one as `beforeWorkoutId`.
   */
  history(
    of: { exerciseId: string; machineId: string | null; exceptWorkoutId?: string; beforeWorkoutId?: string }, unit: Unit,
  ): Promise<PastSession[]>;
  /**
   * The last session of an exercise on the other machine used last, for a first guess. Null if there is none,
   * or if the exercise uses no machines. The machine is null for one that is not added yet.
   */
  lastElsewhere(
    of: { exerciseId: string; machineId: string | null; exceptWorkoutId?: string }, unit: Unit,
  ): Promise<PastSession | null>;
  /** Takes what `history` takes. */
  holds(
    of: { exerciseId: string; machineId: string | null; exceptWorkoutId?: string; beforeWorkoutId?: string },
  ): Promise<{ date: LocalDate; seconds: number[] }[]>;
  /** The dates an exercise was done on, on any machine, oldest first. */
  exerciseDates(exerciseId: string, exceptWorkoutId?: string): Promise<LocalDate[]>;
  /**
   * The dates its main muscles were trained on, by any exercise that mainly trains one of them, oldest
   * first. Its own dates are among them. Null when it has no main muscles.
   */
  muscleDates(exerciseId: string, exceptWorkoutId?: string): Promise<LocalDate[] | null>;
  /** An exercise's machines at a gym, or those in no gym: unnamed ones first, then by name. */
  machinesAt(exerciseId: string, gymId: string | null): Promise<MachineChoice[]>;
  /** The machine to offer for an exercise: the one used last of those at the gym, else the only one there. */
  usualMachine(exerciseId: string, gymId: string): Promise<MachineChoice | null>;
  /** The machine that sets logged without one go to, or null when the next such set makes it. */
  unnamedAt(exerciseId: string, gymId: string | null): Promise<string | null>;
  /** The same machine, made if needed. */
  unnamedMachine(exerciseId: string, gymId: string | null, start?: MachineSetup): Promise<string>;
  machineNames(): Promise<Map<string, MachineName>>;                                       // by id, also of deleted ones
  availableAt(gymId: string | null): Promise<Candidate[]>;                                 // without a gym, what is everywhere; at Home, only what was added
  /**
   * What the owner decided about a place, by the ids of the exercises: those they put on its list by hand or while importing, those they
   * marked as not there, and those they made, which are the same everywhere. What logging a set put there is in none.
   * For Home, `added` has everything on the list, and `imported` what an import put there as only done at home and nobody
   * changed since.
   */
  listAt(gymId: string | null): Promise<{ added: Set<string>; hidden: Set<string>; made: Set<string>; imported: Set<string> }>;
  /**
   * "Not at this gym": takes a machine out of a gym, and hides the exercise there when none of its machines
   * is left, or when no machine is given. Logging a set undoes it, and so does `undoHide` with what this gives.
   */
  hideAt(exerciseId: string, machineId: string | null, gymId: string): Promise<HiddenRow[]>;
  undoHide(hidden: HiddenRow[]): Promise<void>;
  /** Puts an exercise at a gym without a set. With the workout in progress there too, `moveWorkout` takes it along, and back. */
  addAt(exerciseId: string, gymId: string): Promise<void>;
  /** When the time at the gym began: the arrival there within 3 hours before Start, if no other workout had it, or else Start. */
  atGymSince(workoutId: string): Promise<number | null>;
  /** Whether a workout ended by itself, after 2 hours without a set. An empty one was then removed. */
  wasLeftOpen(workoutId: string): Promise<boolean>;
  /** For one that was left open. Dated just after its last change, so that an end by hand on another phone wins. `LEFT_OPEN` keeps when it was. */
  endLeftOpen(workoutId: string, endedAt: number): Promise<void>;
  setsOf(workoutId: string): Promise<LoggedSet[]>;                                         // in the order logged
  everySetOf(exerciseId: string): Promise<LoggedSet[]>;                                    // on any machine, with those of today
  /** Every set counted in reps, with its date, oldest first. Takes what `history` takes. */
  setsWith(
    of: { exerciseId: string; machineId: string | null }, unit: Unit,
  ): Promise<{ weight: number; reps: number; date: LocalDate }[]>;
  candidates(): Promise<Candidate[]>;                                                      // every exercise
  /** Workouts with a set, oldest first. An imported one has no real start time. */
  workoutStarts(): Promise<WorkoutStart[]>;
  done(since: LocalDate, exceptWorkoutId?: string): Promise<DoneExercise[]>;
  /** How many sets there are of each exercise. */
  setCounts(): Promise<Map<string, number>>;
  /** The gyms each exercise was ever done at. One done in a workout without a gym, such as an imported one, has null too. */
  placesOf(): Promise<Map<string, Set<string | null>>>;
  /** For what an import brought, the days of the workouts logged before that. */
  daysBeforeImport(): Promise<Map<string, Set<LocalDate>>>;
  /** The last day each exercise was done on, one for each machine. */
  lastDone(): Promise<{ exerciseId: string; machineId: string | null; date: LocalDate }[]>;
  /** Makes two machines count as one, known by the second. */
  mergeMachines(from: string, into: string): Promise<void>;
  /** Adds missing library exercises, and brings those that nobody changed up to a correction. Never overwrites edits. */
  seedLibrary(exercises?: LibraryExercise[]): Promise<void>;
}

/** With the id of a workout, the key in `local`: when this phone ended it for being left open. */
export const LEFT_OPEN = 'left_open:';

/** True for a row in `local` that is there from the first try of an online backup on. */
export const IS_SYNCED = "key IN ('store', 'last_sync', 'waiting_since')";

/** The key in `local`: what an import put over a change by hand, each with the `id` and `updatedAt` of its row. On this phone only. */
export const PLACED_OVER = 'fitnotes_placed_over';

/** The key in `local`: the ids of exercises, each with some dates. On this phone only. */
export const BEFORE_IMPORT = 'before_import';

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

/** What a set adds to a gym is dated 0, and a little later each time it changes. Any real time is after this. */
export const FIRST_BY_HAND = 1000;

/**
 * Where the owner said a machine is when it was imported is dated from here, so that it can be taken back with the import. An
 * even number tells that nothing else needs it there. What a set adds never gets this far.
 */
export const FIRST_PLACED = 500;
export const IS_PLACED = `updated_at >= ${FIRST_PLACED} AND updated_at < ${FIRST_BY_HAND} AND updated_at % 2 = 0`;

/** Whether a machine was made by using one that nobody had chosen or added. */
export const isMadeByUse = (machineId: string): boolean => machineId.startsWith('um|');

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

/** A row that logging a set wrote about a gym, so that it can be taken back when the workout was at another one. */
interface Added {
  table: 'machines' | 'machine_gyms' | 'exercise_gyms';
  id: string;
  /** A row dated otherwise was changed since, so it is left alone. */
  updatedAt: number;
  /** The exercise was hidden at the gym before. */
  hidden: boolean;
}

/** What a workout in progress added to its gym. */
interface AddedBy {
  rows: Added[];
  /** What `addAt` put at a place, which can be another one than where the workout is now. */
  made: { exerciseId: string; gymId: string }[];
  /** What the owner took off the list of a gym after logging it there, for when the workout comes back to that gym. */
  hidden: Hidden[];
}

interface Hidden { table: 'machine_gyms' | 'exercise_gyms'; id: string; gymId: string }

interface Deps { now(): number; newId(): string }

/** The store and the steps its calls are made of. Inside a transaction they are made again from its `tx`. */
interface Steps extends Store {
  write(table: string, row: { id?: string } & Record<string, SqlValue>, updatedAt: number): Promise<string>;
  /** Everything a set needs before it is saved. Without a machine it takes the unnamed one if `usesMachine`. */
  useAt(
    of: { exerciseId: string; machineId: string | null; usesMachine: boolean; start?: MachineSetup }, gymId: string | null,
  ): Promise<string | null>;
  /** What the steps above have added so far. */
  added: Added[];
  takeBack(old: Added[]): Promise<void>;
  noteAdded(table: Added['table'], id: string, hidden?: boolean): Promise<void>;
  makeAvailable(exerciseId: string, gymId: string): Promise<void>;
  readAdded(workoutId: string): Promise<AddedBy>;
  saveAdded(workoutId: string, by: AddedBy): Promise<void>;
  hiddenOf(links: Hidden[]): Promise<Hidden[]>;
}

export function createStore(db: Db, deps: Deps): Store {
  const { write, useAt, added, takeBack, noteAdded, makeAvailable, readAdded, saveAdded, hiddenOf, ...store } = createSteps(db, deps);
  return store;
}

function createSteps(db: Db, deps: Deps): Steps {
  const added: Added[] = [];
  async function noteAdded(table: Added['table'], id: string, hidden = false): Promise<void> {
    const [row] = await db.all<{ updated_at: number }>(`SELECT updated_at FROM "${table}" WHERE id = ?`, [id]);
    added.push({ table, id, updatedAt: row.updated_at, hidden });
  }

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

  async function listDeleted<T>(table: string): Promise<T[]> {
    checkTable(table);
    return db.all<T>(`SELECT * FROM "${table}" WHERE deleted = 1 ORDER BY rowid`);
  }

  async function remove(table: string, id: string): Promise<void> {
    checkTable(table);
    await db.transaction(async (tx) => {
      // A set logged after the deletion brings these back, so one dated in the future must not count as such.
      const lastSet = table === 'machines' || table === 'machine_gyms' ? (await lastSetTimes(tx)).get(id) ?? 0 : 0;
      await tx.run(
        `UPDATE "${table}" SET deleted = 1, updated_at = MAX(?, updated_at + 1), dirty = 1 WHERE id = ?`,
        [Math.max(deps.now(), lastSet), id]);
    });
  }

  const usualUnnamed = (exerciseId: string, gymId: string | null): string => `um|${exerciseId}|${gymId ?? ''}`;

  const unnamedAt: Store['unnamedAt'] = async (exerciseId, gymId) => {
    const usual = usualUnnamed(exerciseId, gymId);
    // A merged one still takes sets, unless a deleted end machine would hide them.
    const unnamed = [...new Set((await machineGroups(db, exerciseId)).values())]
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

    return unnamed.includes(usual) ? usual : null;        // taken out of this gym earlier
  };

  /**
   * The machine for sets logged without one, made if needed. Its id comes from the exercise and gym, so
   * that two phones make the same one. Once the owner has named or deleted it, another takes its place.
   */
  async function unnamedMachine(exerciseId: string, gymId: string | null, start?: MachineSetup): Promise<string> {
    const held = await unnamedAt(exerciseId, gymId);
    if (held !== null) return held;
    const usual = usualUnnamed(exerciseId, gymId);
    const groups = await machineGroups(db, exerciseId);
    const id = groups.has(usual)
      ? await put('machines', { id: `${usual}|${deps.newId()}`, exercise_id: exerciseId, ...start })
      // Older than any edit, so that a phone that is out of date cannot blank a machine the owner has named or merged.
      : await write('machines', { id: usual, exercise_id: exerciseId, ...start }, 0);
    await noteAdded('machines', id);
    return id;
  }

  // What a set adds to a gym, and taking it back, is dated just after the row's last change and not now. So it never
  // wins over what the owner did on another phone, and a set logged there brings back what was taken back here.
  // That also tells it from what the owner put on the list of a gym by hand, which has the real time.

  /** Puts a machine in a gym, bringing back a removed link. */
  async function linkMachine(machineId: string, gymId: string): Promise<void> {
    const link = { machine_id: machineId, gym_id: gymId };
    if (await get('machine_gyms', pairId('machine_gyms', link)!)) return;
    await noteAdded('machine_gyms', await write('machine_gyms', link, 0));
  }

  // An import dates what it puts on the list of Home 0, then 1 when it is taken back, 2 when it comes again, and so on. So one
  // that is there with an even number is from an import. A set logged at Home, and taking it back, gives odd ones.
  async function timeAt(gymId: string, id: string): Promise<number> {
    if (!isHome(gymId)) return 0;
    const [held] = await db.all<{ updated_at: number }>('SELECT updated_at FROM exercise_gyms WHERE id = ?', [id]);
    const next = (held?.updated_at ?? 0) + 1;
    return next % 2 === 1 ? next : next + 1;
  }

  /** Marks an exercise as available at a gym, undoing a hiding. */
  async function makeAvailable(exerciseId: string, gymId: string): Promise<void> {
    const link = { exercise_id: exerciseId, gym_id: gymId };
    const id = pairId('exercise_gyms', link)!;
    const held = await get<{ available: number }>('exercise_gyms', id);
    if (held?.available) return;
    await write('exercise_gyms', { ...link, available: 1 }, await timeAt(gymId, id));
    await noteAdded('exercise_gyms', id, held?.available === 0);
  }

  const useAt: Steps['useAt'] = async ({ exerciseId, machineId: given, usesMachine, start }, gymId) => {
    const machineId = given === null && usesMachine ? await unnamedMachine(exerciseId, gymId, start) : given;
    if (gymId !== null) {
      if (machineId !== null) await linkMachine(machineId, gymId);
      await makeAvailable(exerciseId, gymId);
    }
    return machineId;
  };

  /** The sets of an exercise, one group for each workout, oldest first. */
  async function workoutSets(
    { exerciseId, exceptWorkoutId = null, beforeWorkoutId = null }: {
      exerciseId: string; exceptWorkoutId?: string | null; beforeWorkoutId?: string | null;
    },
    condition: string, params: SqlValue[] = [],
  ): Promise<SetRow[][]> {
    const rows = await db.all<SetRow>(
      `SELECT s.workout_id, s.machine_id, w.date, s.weight, s.unit, s.reps, s.seconds, s.suggested_reps
       FROM sets s JOIN workouts w ON w.id = s.workout_id
       WHERE s.exercise_id = ? AND s.deleted = 0 AND w.deleted = 0 AND w.id IS NOT ? AND ${condition}
         AND (? IS NULL OR (w.date, w.started_at, w.id) < (SELECT date, started_at, id FROM workouts WHERE id = ?))
       ORDER BY w.date, w.started_at, w.id, s.position, s.logged_at`,
      [exerciseId, exceptWorkoutId, ...params, beforeWorkoutId, beforeWorkoutId]);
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

  /** The sessions on one machine and those merged into it. */
  async function setsOnMachine(of: Parameters<typeof workoutSets>[0], machineId: string, condition: string): Promise<SetRow[][]> {
    const group = (await machineGroups(db, of.exerciseId)).get(machineId);
    if (group?.end.deleted) return [];
    const machineIds = group?.machines.map(({ id }) => id) ?? [machineId];
    return workoutSets(of, `${condition} AND s.machine_id IN (${machineIds.map(() => '?').join(', ')})`, machineIds);
  }

  /** The sessions that count as the history of an exercise, which goes by machine only when its kind uses them. */
  async function sessionsOf(of: Parameters<Store['history']>[0], condition: string): Promise<SetRow[][]> {
    const { exerciseId, machineId } = of;
    if (!usesMachines((await get<{ kind: Kind }>('exercises', exerciseId))?.kind)) return workoutSets(of, condition);
    if (machineId === null) throw new Error(`The history of ${exerciseId} needs a machine`);
    return setsOnMachine(of, machineId, condition);
  }

  const history: Store['history'] = async (of, unit) => {
    const sessions = await sessionsOf(of, 's.reps IS NOT NULL AND s.seconds IS NULL');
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
      .map(({ end: { exercise_id, merged_into, deleted, model, ...choice } }) => choice)
      .sort((a, b) => Number(a.name !== null) - Number(b.name !== null)
        || byName(a.name ?? '', b.name ?? '')
        || (a.id < b.id ? -1 : 1));
  };

  /** Undoes what a workout added to a gym it was not at, unless something else needs it there. */
  async function takeBack(old: Added[]): Promise<void> {
    const of = (table: Added['table']) => old.filter((row) => row.table === table);
    /** The row, if it still is as the workout left it. */
    const untouched = async <T>({ table, id, updatedAt }: Added): Promise<T | null> => {
      const row = await get<T & { updated_at: number }>(table, id);
      return row?.updated_at === updatedAt ? row : null;
    };
    const lastSets = await lastSetTimes(db);
    // Sets from before the owner hid the row do not count: they are older than what brought it back.
    const isUsed = ({ updatedAt }: Added, id: string): boolean => (lastSets.get(id) ?? 0) > updatedAt;
    const takeOut = ({ table, id }: Added, time = 0) => write(table, { id, deleted: 1 }, time);

    const groups = await machineGroups(db);
    // An unnamed machine that the owner wrote something on, or merged another into, stays where it is.
    const staying = new Set<string>();
    for (const row of of('machines')) {
      const group = groups.get(row.id);
      if (!group) continue;
      const inUse = (await db.all('SELECT 1 FROM sets WHERE machine_id = ? AND deleted = 0', [row.id])).length > 0;
      if (!inUse && group.machines.length === 1 && await untouched(row)) await takeOut(row);
      else if (group.end.name === null) staying.add(row.id);
    }
    for (const row of of('machine_gyms')) {
      const link = await untouched<{ machine_id: string; gym_id: string }>(row);
      if (!link || staying.has(link.machine_id)) continue;
      const same = groups.get(link.machine_id)?.machines.map(({ id }) => id) ?? [link.machine_id];
      const links = same.map((id) => pairId('machine_gyms', { machine_id: id, gym_id: link.gym_id })!);
      if (!links.some((id) => isUsed(row, id))) await takeOut(row);
    }
    for (const row of of('exercise_gyms')) {
      const link = await untouched<{ exercise_id: string; gym_id: string }>(row);
      if (!link || isUsed(row, row.id)) continue;
      if (row.hidden) {
        const ticked = await db.all(
          `SELECT 1 FROM machine_gyms l JOIN machines m ON m.id = l.machine_id
           WHERE m.exercise_id = ? AND l.gym_id = ? AND l.deleted = 0 AND l.updated_at > ?`, [link.exercise_id, link.gym_id, row.updatedAt]);
        if (ticked.length === 0) await write('exercise_gyms', { id: row.id, available: 0 }, 0);
      }
      else if ((await machinesAt(link.exercise_id, link.gym_id)).length === 0) await takeOut(row, await timeAt(link.gym_id, row.id));
    }
  }

  // What the workout in progress has added is kept on this phone only, for the last workout that added something.
  async function readAdded(workoutId: string): Promise<AddedBy> {
    const [row] = await db.all<{ value: string }>("SELECT value FROM local WHERE key = 'added'");
    const last: { workoutId: string; rows: Added[] } & Partial<AddedBy> | null = row ? JSON.parse(row.value) : null;
    return last?.workoutId === workoutId ? { rows: last.rows, made: last.made ?? [], hidden: last.hidden ?? [] } : { rows: [], made: [], hidden: [] };
  }
  /** Of these links, those that the owner took off the list of their gym. */
  async function hiddenOf(links: Hidden[]): Promise<Hidden[]> {
    const states = await Promise.all(links.map(({ table, id }) => db.all<{ deleted: number; available?: number }>(
      `SELECT * FROM "${table}" WHERE id = ?`, [id])));
    return links.filter(({ table }, i) => {
      const [held] = states[i];
      return held && (table === 'machine_gyms' ? held.deleted === 1 : held.deleted === 0 && held.available === 0);
    });
  }
  const saveAdded = (workoutId: string, by: AddedBy): Promise<void> => db.run(
    "INSERT OR REPLACE INTO local (key, value) VALUES ('added', ?)", [JSON.stringify({ workoutId, ...by })]);

  // A gym can be deleted on another phone during a workout there.
  const liveGym = 'CASE WHEN EXISTS (SELECT 1 FROM gyms g WHERE g.id = w.gym_id AND g.deleted = 1) THEN NULL ELSE w.gym_id END';
  const gymOf = async (workoutId: string): Promise<string | null> => (
    await db.all<{ gym_id: string | null }>(`SELECT ${liveGym} AS gym_id FROM workouts w WHERE w.id = ?`, [workoutId]))[0]?.gym_id ?? null;
  const openWorkouts = (): Promise<OpenWorkout[]> => db.all<OpenWorkout>(
    `SELECT w.id, ${liveGym} AS gym_id, w.started_at,
       (SELECT MAX(s.logged_at) FROM sets s WHERE s.workout_id = w.id AND s.deleted = 0) AS last_set_at
     FROM workouts w WHERE w.ended_at IS NULL AND w.deleted = 0
     ORDER BY w.started_at DESC`);

  return {
    write,
    unnamedMachine,
    useAt,
    added,
    takeBack,
    noteAdded,
    makeAvailable,
    readAdded,
    saveAdded,
    hiddenOf,
    put,
    get,
    list,
    listDeleted,
    remove,
    transaction: (work) => db.transaction((tx) => work(createStore(tx, deps))),

    gymOf,
    openWorkouts,
    openWorkout: async () => (await openWorkouts())[0] ?? null,

    logSet(set) {
      return db.transaction(async (tx) => {
        const { get, put, gymOf, useAt, added, readAdded, saveAdded } = createSteps(tx, deps);
        if (!await get('workouts', set.workoutId)) throw new Error(`No workout ${set.workoutId}`);
        const exercise = await get<{ kind: Kind }>('exercises', set.exerciseId);
        if (!exercise) throw new Error(`No exercise ${set.exerciseId}`);
        if (set.machineId !== null) {
          const group = (await machineGroups(tx, set.exerciseId)).get(set.machineId);
          if (!group || group.end.deleted) {
            throw new Error(`No machine ${set.machineId} for exercise ${set.exerciseId}`);
          }
        }
        const machineId = await useAt({ ...set, usesMachine: usesMachines(exercise.kind) }, await gymOf(set.workoutId));
        if (added.length > 0) {
          const before = await readAdded(set.workoutId);
          await saveAdded(set.workoutId, { ...before, rows: [...before.rows, ...added] });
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

    moveWorkout(workoutId, gymId) {
      return db.transaction(async (tx) => {
        const { get, put, write, useAt, added, takeBack, machinesAt, makeAvailable, readAdded, saveAdded, hiddenOf } = createSteps(tx, deps);
        const workout = await get<{ gym_id: string | null }>('workouts', workoutId);
        if (!workout) throw new Error(`No workout ${workoutId}`);
        if (workout.gym_id === gymId) return;
        const old = await readAdded(workoutId);
        await put('workouts', { id: workoutId, gym_id: gymId });

        // Deleted sets move too, so that one brought back later is on a machine of the new gym.
        const sets = await tx.all<{ id: string; exercise_id: string; machine_id: string | null; deleted: number }>(
          'SELECT id, exercise_id, machine_id, deleted FROM sets WHERE workout_id = ? ORDER BY position', [workoutId]);
        const from = workout.gym_id;
        const hiddenHere = from === null ? [] : await hiddenOf(sets.flatMap(({ exercise_id, machine_id }): Hidden[] => [
          { table: 'exercise_gyms', id: pairId('exercise_gyms', { exercise_id, gym_id: from })!, gymId: from },
          ...(machine_id === null ? [] : [{ table: 'machine_gyms' as const, id: pairId('machine_gyms', { machine_id, gym_id: from })!, gymId: from }]),
        ]));
        // Unless the owner has put it back on that list meanwhile.
        const hiddenThere = await hiddenOf(old.hidden.filter((one) => one.gymId === gymId));
        for (const { id, exercise_id: exerciseId, machine_id: machineId, deleted } of sets) {
          const group = machineId === null ? undefined : (await machineGroups(tx, exerciseId)).get(machineId);
          if (group?.end.deleted) continue;
          const unnamed = group !== undefined && group.end.name === null
            && group.machines.find((machine) => machine.id === machineId)?.name === null;
          // What this workout's first set gave it goes along. One that the owner set something on stays, as it is.
          const made = old.rows.find((row) => row.table === 'machines' && row.id === machineId);
          const isMade = made !== undefined && (await get<{ updated_at: number }>('machines', made.id))?.updated_at === made.updatedAt;
          const start = unnamed && isMade ? setupOf(group.end) : undefined;
          const now = await useAt({ exerciseId, machineId: unnamed ? null : machineId, usesMachine: unnamed, start }, gymId);
          if (now === machineId) continue;
          // A deleted one is dated just after its last change, so that an Undo on another phone wins.
          if (deleted) await write('sets', { id, machine_id: now, deleted }, 0);
          else await put('sets', { id, machine_id: now });
        }
        // What was made here goes along, unless it was hidden here since, or has a machine here that stays.
        const isMadeHere = (one: AddedBy['made'][number]): boolean => one.gymId === workout.gym_id;
        const hidden = new Set<string>();
        for (const { exerciseId } of old.made.filter(isMadeHere)) {
          const link = pairId('exercise_gyms', { exercise_id: exerciseId, gym_id: workout.gym_id })!;
          if (!(await get<{ available: number }>('exercise_gyms', link))?.available) hidden.add(exerciseId);
        }
        await takeBack(old.rows);
        const made: AddedBy['made'] = [];
        for (const one of old.made) {
          if (isMadeHere(one) && (hidden.has(one.exerciseId) || (await machinesAt(one.exerciseId, workout.gym_id)).length > 0)) continue;
          if (gymId !== null) await makeAvailable(one.exerciseId, gymId);
          made.push(one);
        }
        for (const { table, id } of hiddenThere) {
          // Later than the sets logged meanwhile, or a restore would show it again.
          await write(table, table === 'machine_gyms' ? { id, deleted: 1 } : { id, available: 0 }, deps.now());
        }
        await saveAdded(workoutId, { rows: added, made, hidden: [...old.hidden.filter((one) => one.gymId !== from && one.gymId !== gymId), ...hiddenHere] });
      });
    },

    ...readsPast(db),
    history,
    machinesAt,
    unnamedAt,

    async usualMachine(exerciseId, gymId) {
      const here = await machinesAt(exerciseId, gymId);
      if (here.length < 2) return here[0] ?? null;
      const groups = await machineGroups(db, exerciseId);
      const used = await db.all<{ machine_id: string }>(
        `SELECT s.machine_id FROM sets s JOIN workouts w ON w.id = s.workout_id
         WHERE s.exercise_id = ? AND s.machine_id IS NOT NULL AND s.deleted = 0 AND w.deleted = 0
         ORDER BY w.date DESC, w.started_at DESC, s.position DESC`,
        [exerciseId]);
      for (const { machine_id: id } of used) {
        const machine = here.find((choice) => choice.id === groups.get(id)?.end.id);
        if (machine) return machine;
      }
      return null;
    },

    async machineNames() {
      const links = await db.all<{ machine_id: string; id: string; name: string }>(
        // A machine can be at Home before Home was ever chosen, which makes its row.
        `SELECT l.machine_id, l.gym_id AS id, g.name FROM machine_gyms l LEFT JOIN gyms g ON g.id = l.gym_id
         WHERE l.deleted = 0 AND (g.deleted = 0 OR l.gym_id = '${HOME.id}') ORDER BY g.id IS NULL, g.rowid`);
      const names = new Map<string, MachineName>();
      for (const { end, machines } of new Set((await machineGroups(db)).values())) {
        const ids = machines.map(({ id }) => id);
        const gyms = [...new Set(links.filter((link) => ids.includes(link.machine_id)).map(gymName))];
        // One said to be different from an imported one was copied from it, but is not in the file.
        const inFile = end.id.startsWith('fn-m-') && end.model?.trim().toLowerCase() !== end.name?.trim().toLowerCase() ? end.model : null;
        for (const id of ids) names.set(id, { id: end.id, name: end.name, gyms, deleted: end.deleted === 1, ...(inFile && { inFile }) });
      }
      return names;
    },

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
      const sessions = await sessionsOf(of, 's.seconds IS NOT NULL');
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
        `((e.everywhere = 1 AND ?) OR EXISTS (${link} AND g.available = 1))
         AND NOT EXISTS (${link} AND g.available = 0)`,
        [isHome(gymId) ? 0 : 1, gymId, gymId]);
    },

    async listAt(gymId) {
      const made = await db.all<{ id: string }>('SELECT id FROM exercises WHERE custom = 1 AND deleted = 0');
      const links = await db.all<{ exercise_id: string; available: number; updated_at: number; isOnly: number }>(
        `SELECT exercise_id, available, updated_at, EXISTS (SELECT 1 FROM json_each((SELECT value FROM local WHERE key = ?))
           WHERE json_extract(value, '$.id') = exercise_gyms.id AND json_extract(value, '$.updatedAt') = updated_at AND json_extract(value, '$.isOnly')) AS isOnly
         FROM exercise_gyms WHERE gym_id = ? AND deleted = 0`, [PLACED_OVER, gymId]);
      // Home has nothing by itself, so all that is there was put there.
      const byHand = links.filter((link) => link.available === 1 && (isHome(gymId) || link.updated_at >= FIRST_PLACED));
      return {
        made: new Set(made.map(({ id }) => id)),
        added: new Set(byHand.map((link) => link.exercise_id)),
        imported: new Set(links.filter((link) => link.available === 1 && ((link.updated_at < FIRST_PLACED && link.updated_at % 2 === 0) || link.isOnly === 1)).map((link) => link.exercise_id)),
        hidden: new Set(links.filter((link) => link.available === 0).map((link) => link.exercise_id)),
      };
    },

    hideAt(exerciseId, machineId, gymId) {
      return db.transaction(async (tx) => {
        const { get, write, remove, machinesAt, listAt } = createSteps(tx, deps);
        const hidden: HiddenRow[] = [];
        const note = async (table: HiddenRow['table'], id: string, before: HiddenRow['before']) => {
          const [row] = await tx.all<{ updated_at: number }>(`SELECT updated_at FROM "${table}" WHERE id = ?`, [id]);
          hidden.push({ table, id, updatedAt: row.updated_at, before });
        };
        if (machineId !== null) {
          const group = (await machineGroups(tx, exerciseId)).get(machineId);
          if (!group) throw new Error(`No machine ${machineId} for exercise ${exerciseId}`);
          for (const { id } of group.machines) {
            const linkId = pairId('machine_gyms', { machine_id: id, gym_id: gymId })!;
            if (!await get('machine_gyms', linkId)) continue;
            await remove('machine_gyms', linkId);
            await note('machine_gyms', linkId, {});
          }
          if ((await machinesAt(exerciseId, gymId)).length > 0) return hidden;
        }
        const link = { exercise_id: exerciseId, gym_id: gymId };
        // As in `remove`: a set dated in the future must not bring it back.
        const linkId = pairId('exercise_gyms', link)!;
        const lastSet = (await lastSetTimes(tx)).get(linkId) ?? 0;
        const before = await get<{ available: number; updated_at: number }>('exercise_gyms', linkId);
        const isImported = isHome(gymId) && (await listAt(gymId)).imported.has(exerciseId);
        await write('exercise_gyms', { ...link, available: 0 }, Math.max(deps.now(), lastSet));
        await note('exercise_gyms', linkId, before && { available: before.available, ...(isImported && { updated_at: before.updated_at }) });
        return hidden;
      });
    },

    addAt(exerciseId, gymId) {
      return db.transaction(async (tx) => {
        const { get, put, openWorkout, noteAdded, added, readAdded, saveAdded } = createSteps(tx, deps);
        const link = { exercise_id: exerciseId, gym_id: gymId };
        const held = await get<{ available: number }>('exercise_gyms', pairId('exercise_gyms', link)!);
        if (held?.available) return;
        const id = await put('exercise_gyms', { ...link, available: 1 });
        const open = await openWorkout();
        if (open?.gym_id !== gymId) return;
        await noteAdded('exercise_gyms', id, held?.available === 0);
        const before = await readAdded(open.id);
        await saveAdded(open.id, { ...before, rows: [...before.rows, ...added], made: [...before.made, { exerciseId, gymId }] });
      });
    },

    undoHide(hidden) {
      return db.transaction(async (tx) => {
        const { put, remove } = createSteps(tx, deps);
        // The online backup would keep the later date, and then only what was hidden at the other gyms tells that it is not there.
        const [{ isSent }] = await tx.all<{ isSent: number }>(`SELECT EXISTS (SELECT 1 FROM local WHERE ${IS_SYNCED}) AS isSent`);
        const home = isSent ? hidden.filter(({ before }) => before?.updated_at !== undefined) : [];
        for (const { table, id, updatedAt, before } of home.length > 0 ? home : hidden) {
          const [row] = await tx.all<{ updated_at: number }>(`SELECT updated_at FROM "${table}" WHERE id = ?`, [id]);
          if (row?.updated_at !== updatedAt) continue;
          const { updated_at: date, ...values } = before ?? {};
          if (date !== undefined && !isSent) await tx.run(`UPDATE "${table}" SET available = ?, updated_at = ? WHERE id = ?`, [values.available!, date, id]);
          else if (before) await put(table, { id, ...values });
          else await remove(table, id);
        }
      });
    },

    async atGymSince(workoutId) {
      const [row] = await db.all<{ since: number }>(`SELECT ${SINCE} AS since FROM workouts w WHERE w.id = ?`, [workoutId]);
      return row?.since ?? null;
    },

    async wasLeftOpen(workoutId) {
      const [row] = await db.all<{
        started_at: number; ended_at: number | null; deleted: number; updated_at: number; last_set_at: number | null;
      }>(
        `SELECT started_at, ended_at, deleted, updated_at,
           (SELECT MAX(logged_at) FROM sets WHERE workout_id = w.id AND deleted = 0) AS last_set_at
         FROM workouts w WHERE id = ?`, [workoutId]);
      if (!row) return false;
      if (row.last_set_at !== null) return row.deleted === 0 && row.ended_at === row.last_set_at;
      // An empty one still there after 2 hours is always removed for that.
      return row.deleted === 1 && closeStale({ startedAt: row.started_at, lastSetAt: null }, row.updated_at) !== null;
    },

    endLeftOpen: async (workoutId, endedAt) => {
      await createSteps(db, deps).write('workouts', { id: workoutId, ended_at: endedAt }, 0);
      await db.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [LEFT_OPEN + workoutId, String(deps.now())]);
    },

    setsOf: (workoutId) => db.all<LoggedSet>(
      `SELECT id, exercise_id, machine_id, weight, unit, reps, seconds, logged_at FROM sets
       WHERE workout_id = ? AND deleted = 0 ORDER BY position, logged_at`, [workoutId]),

    everySetOf: (exerciseId) => db.all<LoggedSet>(
      `SELECT s.id, s.exercise_id, s.machine_id, s.weight, s.unit, s.reps, s.seconds, s.logged_at
       FROM sets s JOIN workouts w ON w.id = s.workout_id
       WHERE s.exercise_id = ? AND s.deleted = 0 AND w.deleted = 0 ORDER BY w.date, w.started_at, s.position`, [exerciseId]),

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
      return rows.map((row) => ({ ...row, imported: isImported(row.id) }));
    },

    done(since, exceptWorkoutId) {
      return db.all<DoneExercise>(
        `SELECT s.exercise_id AS exerciseId, w.date
         FROM sets s JOIN workouts w ON w.id = s.workout_id
         WHERE s.deleted = 0 AND w.deleted = 0 AND w.date >= ? AND w.id IS NOT ?
         GROUP BY s.exercise_id, w.date
         ORDER BY w.date, s.exercise_id`,
        [since, exceptWorkoutId ?? null]);
    },

    async daysBeforeImport() {
      const [row] = await db.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [BEFORE_IMPORT]);
      return new Map(Object.entries(row ? JSON.parse(row.value) as Record<string, LocalDate[]> : {}).map(([id, dates]) => [id, new Set(dates)]));
    },

    async setCounts() {
      const rows = await db.all<{ id: string; count: number }>(
        `SELECT s.exercise_id AS id, COUNT(*) AS count FROM sets s JOIN workouts w ON w.id = s.workout_id
         WHERE s.deleted = 0 AND w.deleted = 0 GROUP BY s.exercise_id`);
      return new Map(rows.map(({ id, count }) => [id, count]));
    },

    async placesOf() {
      const rows = await db.all<{ exercise_id: string; gym_id: string | null }>(
        `SELECT DISTINCT s.exercise_id, w.gym_id FROM sets s JOIN workouts w ON w.id = s.workout_id
         WHERE s.deleted = 0 AND w.deleted = 0`);
      const places = new Map<string, Set<string | null>>();
      for (const { exercise_id: id, gym_id: gymId } of rows) places.set(id, (places.get(id) ?? new Set()).add(gymId));
      return places;
    },

    lastDone: () => db.all<{ exerciseId: string; machineId: string | null; date: LocalDate }>(
      `SELECT s.exercise_id AS exerciseId, s.machine_id AS machineId, MAX(w.date) AS date
       FROM sets s JOIN workouts w ON w.id = s.workout_id
       WHERE s.deleted = 0 AND w.deleted = 0
       GROUP BY s.exercise_id, s.machine_id`),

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

    seedLibrary(exercises = library) {
      return db.transaction(async (tx) => {
        const { write } = createSteps(tx, deps);
        // Deleted rows count as present, so that a deletion stays.
        const dates = new Map((await tx.all<{ id: string; updated_at: number }>('SELECT id, updated_at FROM exercises')).map((row) => [row.id, row.updated_at]));
        for (const { revised = 0, ...exercise } of exercises) {
          if ((dates.get(exercise.id) ?? -1) >= revised) continue;
          // Dated by its corrections, which is older than any edit. So the newer of two libraries wins over the older, on
          // every phone and in every backup, and a change by the owner wins over both.
          await write('exercises', {
            ...exercise,
            primary_muscles: JSON.stringify(exercise.primary_muscles),
            secondary_muscles: JSON.stringify(exercise.secondary_muscles),
            everywhere: exercise.everywhere ? 1 : 0,
          }, revised);
        }
      });
    },
  };
}
