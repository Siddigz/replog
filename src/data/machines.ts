// The owner can merge machines. Each keeps its row, sets and gyms, and points at the other through `merged_into`.
import type { Unit } from '../core/types';
import type { Db } from './db';

export interface Machine {
  id: string;
  exercise_id: string;
  name: string | null;
  unit: Unit | null;
  step: number | null;
  step_unit: Unit | null;
  note: string | null;
  merged_into: string | null;
  deleted: number;
}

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

/** The group of each machine by its id, for one exercise or all. Machines are in order of id. */
export async function machineGroups(db: Db, exerciseId: string | null = null): Promise<Map<string, MachineGroup>> {
  const machines = await db.all<Machine>(
    `SELECT id, exercise_id, name, unit, step, step_unit, note, merged_into, deleted FROM machines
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
