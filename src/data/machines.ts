// The owner can merge machines. Each keeps its row, sets and gyms, and points at the other through `merged_into`.
import type { MachineSetup } from '../core/setup';
import type { Db } from './db';
import { pairId } from './values';

export interface Machine extends MachineSetup {
  id: string;
  exercise_id: string;
  name: string | null;
  /** For one that an import made: its name in the file. With this and no name of its own, it is called what its exercise is. */
  model: string | null;
  note: string | null;
  merged_into: string | null;
  deleted: number;
}

/** What another machine in place of this one is loaded with. */
export const setupOf = ({ unit, step, step_unit, plates, empty_weight, empty_unit }: MachineSetup): MachineSetup => (
  { unit, step, step_unit, plates, empty_weight, empty_unit });

/** Machines that count as one, known by the end machine. If that one is deleted, they all are. */
export interface MachineGroup { end: Machine; machines: Machine[] }

/** The machine that a chain of merges ends at. */
function endOf(machine: Machine, byId: Map<string, Machine>): Machine {
  const path = [machine];
  for (;;) {
    const last = path[path.length - 1];
    const next = last.merged_into === null ? undefined : byId.get(last.merged_into);
    if (next?.exercise_id !== last.exercise_id) return last;
    const start = path.indexOf(next);
    // Two phones can merge machines into each other. Every phone then takes the lowest id.
    if (start >= 0) return path.slice(start).reduce((lowest, other) => (other.id < lowest.id ? other : lowest));
    path.push(next);
  }
}

/**
 * The group of each machine by its id, for one exercise or all. Machines are in order of id. An imported one that the owner
 * did not name has the name of its exercise here. Its row has none, so what shows a name takes it from here.
 */
export async function machineGroups(db: Db, exerciseId: string | null = null): Promise<Map<string, MachineGroup>> {
  const machines = await db.all<Machine>(
    `SELECT id, exercise_id, model, unit, step, step_unit, plates, empty_weight, empty_unit, note, merged_into, deleted,
       CASE WHEN name IS NULL AND model IS NOT NULL THEN (SELECT e.name FROM exercises e WHERE e.id = machines.exercise_id) ELSE name END AS name
     FROM machines
     WHERE ? IS NULL OR exercise_id = ? ORDER BY id`,
    [exerciseId, exerciseId]);
  const byId = new Map(machines.map((machine) => [machine.id, machine]));
  const groups = new Map<string, MachineGroup>();
  for (const machine of machines) {
    const end = endOf(machine, byId);
    const group = groups.get(end.id) ?? { end, machines: [] };
    group.machines.push(machine);
    groups.set(end.id, group).set(machine.id, group);
  }
  return groups;
}

/**
 * When the last set was logged that deleting a row hides, by the row's id. For a machine those are its own sets
 * and, for the end machine of a group, all of the group's (0 without any). For a machine or an exercise at a
 * gym, those logged there.
 */
export async function lastSetTimes(db: Db): Promise<Map<string, number>> {
  const own = new Map((await db.all<{ id: string; at: number | null }>(
    `SELECT s.machine_id AS id, MAX(s.logged_at) AS at FROM sets s JOIN workouts w ON w.id = s.workout_id
     WHERE s.deleted = 0 AND w.deleted = 0 AND s.machine_id IS NOT NULL GROUP BY s.machine_id`))
    .map(({ id, at }) => [id, at ?? 0]));
  const times = new Map<string, number>();
  for (const [id, { end, machines }] of await machineGroups(db)) {
    const hidden = end.id === id ? machines : [{ id }];
    times.set(id, Math.max(...hidden.map((machine) => own.get(machine.id) ?? 0)));
  }
  const atGyms = await db.all<{ machine_id: string | null; exercise_id: string; gym_id: string; at: number | null }>(
    `SELECT s.machine_id, s.exercise_id, w.gym_id, MAX(s.logged_at) AS at FROM sets s JOIN workouts w ON w.id = s.workout_id
     WHERE s.deleted = 0 AND w.deleted = 0 AND w.gym_id IS NOT NULL GROUP BY s.machine_id, s.exercise_id, w.gym_id`);
  for (const { at, ...link } of atGyms) {
    for (const table of link.machine_id === null ? ['exercise_gyms'] : ['exercise_gyms', 'machine_gyms']) {
      const id = pairId(table, link)!;
      times.set(id, Math.max(times.get(id) ?? 0, at ?? 0));
    }
  }
  return times;
}
