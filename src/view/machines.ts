// Which machine an exercise is done on, and the questions about it.
import type { LocalDate, Unit } from '../core/types';
import type { Machine } from '../data/machines';
import { isMadeByUse } from '../data/store';
import type { LoggedSet, MachineChoice, MachineName, Store } from '../data/store';
import { shown } from './amounts';
import { capital, dateText, listText } from './names';
import { formatNumber } from './numbers';

/** Given as a machine: the one here without a name, which the first set logged on it makes. */
export const UNNAMED = 'unnamed';

export interface Of { exerciseId: string; machineId: string | null }

export interface MachineOption { id: string; name: string; detail: string | null }

export interface SameQuestion { machineId: string; name: string; gym: string; last: string[] }

/** A machine from FitNotes that is in no gym yet. */
export interface OldMachine { id: string; name: string; last: string[] }

// Made from the machine and the gym, so that one answer given twice, or on two phones, makes one machine.
const differentId = (machineId: string, gymId: string): string => `dm|${machineId}|${gymId}`;

/** The machine that is at a gym in place of another one, since the owner said that they are different. */
async function differentAt(
  store: Store, { exerciseId, machineId }: { exerciseId: string; machineId: string }, gymId: string, names: Map<string, MachineName>,
): Promise<string | null> {
  const id = names.get(differentId(machineId, gymId))?.id;
  if (id === undefined) return null;
  const here = (await store.machinesAt(exerciseId, gymId)).map((machine) => machine.id);
  return here.includes(id) && !here.includes(machineId) ? id : null;
}

/** Which machine to go on with, given the one that was opened or picked. */
export async function chooseMachine(
  store: Store, { exerciseId, machineId: wanted }: Of, gymId: string | null, names: Map<string, MachineName>,
): Promise<{ machineId: string | null; mustPick: boolean }> {
  const named = wanted === null ? undefined : names.get(wanted);
  if (named && !named.deleted) {
    const different = gymId !== null && await differentAt(store, { exerciseId, machineId: named.id }, gymId, names);
    return { machineId: different || named.id, mustPick: false };
  }
  if (wanted === UNNAMED) {
    const here = await store.machinesAt(exerciseId, gymId);
    return { machineId: here.find(({ name }) => name === null)?.id ?? null, mustPick: false };
  }
  if (gymId === null) {
    const id = await store.unnamedAt(exerciseId, null);
    return { machineId: id && (names.get(id)?.id ?? id), mustPick: false };
  }
  const usual = await store.usualMachine(exerciseId, gymId);
  return { machineId: usual?.id ?? null, mustPick: !usual && (await store.machinesAt(exerciseId, gymId)).length > 1 };
}

/** The sets of a workout that belong to an exercise, or to one of its machines. */
export function setsOn(sets: LoggedSet[], { exerciseId, machineId }: Of, onMachine: boolean, names: Map<string, MachineName>): LoggedSet[] {
  const endOf = (id: string | null) => id && (names.get(id)?.id ?? id);
  return sets.filter((set) => set.exercise_id === exerciseId
    && (!onMachine || (machineId !== null && endOf(set.machine_id) === machineId)));
}

/** The import gives them these ids. One that was only taken out of its gym is in no gym either. */
const isOld = ({ id }: Pick<MachineChoice, 'id'>): boolean => id.startsWith('fn-m-');

/** The machines to pick from. `known` leaves out the one still to be made. */
export async function readMachines(store: Store, exerciseId: string, gymId: string | null): Promise<{ all: MachineOption[]; known: number }> {
  const here = await store.machinesAt(exerciseId, gymId);
  const old = gymId === null ? [] : (await store.machinesAt(exerciseId, null)).filter(isOld);
  const options = [...here, ...old].map((machine): MachineOption => ({
    id: machine.id, name: machine.name ?? 'Without a name', detail: old.includes(machine) ? 'From FitNotes' : null,
  }));
  if (here.some(({ name }) => name === null)) return { all: options, known: options.length };
  return { all: [...options, { id: UNNAMED, name: 'Another machine', detail: 'Not added yet' }], known: options.length };
}

/** The heaviest set of a machine's last workout, such as "90 lb, 10 reps". */
async function lastOn(store: Store, of: Of, unit: Unit): Promise<{ date: LocalDate; text: string } | null> {
  const last = (await store.history({ exerciseId: of.exerciseId, machineId: of.machineId }, unit)).at(-1);
  if (!last) return null;
  const top = last.sets.reduce((heaviest, set) => (set.weight > heaviest.weight ? set : heaviest));
  return { date: last.date, text: `${formatNumber(shown(top))} ${unit}, ${top.reps} ${top.reps === 1 ? 'rep' : 'reps'}` };
}

export async function askSame(
  store: Store, { exerciseId, machineId }: { exerciseId: string; machineId: string }, gymId: string | null,
  names: Map<string, MachineName>, unit: Unit,
): Promise<SameQuestion | null> {
  const { name, gyms } = names.get(machineId) ?? { name: null, gyms: [] };
  if (gymId === null || gyms.length === 0) return null;
  if ((await store.machinesAt(exerciseId, gymId)).some(({ id }) => id === machineId)) return null;
  const last = await lastOn(store, { exerciseId, machineId }, unit);
  const gym = listText(gyms);
  return { machineId, name: name ?? 'Without a name', gym, last: last ? [`Last time at ${gym}`, last.text] : [`At ${gym}`] };
}

/**
 * Puts a machine of another gym in this one as well. When it is not the same, a new one with its name and settings goes
 * there. Gives the one to go on with. Once there is an answer, another one changes nothing.
 */
export function answerSame(
  store: Store, { machineId, gymId, same }: { machineId: string; gymId: string; same: boolean },
): Promise<string> {
  return store.transaction(async (inside) => {
    const machine = await inside.get<Machine & { brand: string | null; model: string | null }>('machines', machineId);
    if (!machine) throw new Error(`No machine ${machineId}`);
    const { exercise_id, name, brand, model, unit, step, step_unit, plates, empty_weight, empty_unit } = machine;
    const names = await inside.machineNames();
    const settled = await differentAt(inside, { exerciseId: exercise_id, machineId }, gymId, names)
      ?? (await inside.machinesAt(exercise_id, gymId)).find((one) => one.id === machineId)?.id;
    if (settled) return settled;

    let id = machineId;
    if (!same) {
      const own = differentId(machineId, gymId);
      const before = names.get(own);
      // One that was taken out of the gym or deleted comes back.
      id = before && !before.deleted ? before.id : await inside.put('machines', {
        id: own, exercise_id, name, brand, model, unit, step, step_unit, plates, empty_weight, empty_unit,
      });
    }
    await inside.put('machine_gyms', { machine_id: id, gym_id: gymId });
    await inside.put('exercise_gyms', { exercise_id, gym_id: gymId, available: 1 });
    return id;
  });
}

/**
 * Whether the first set on a machine can have been on an old one. A setting can have made the machine before that set.
 * One that was picked, added by name or said to be different from another is known not to be.
 */
export async function canBeOld(store: Store, { exerciseId, machineId }: Of, names: Map<string, MachineName>): Promise<boolean> {
  if (machineId === null) return true;
  if (!isMadeByUse(machineId) || [...names].some(([id, one]) => one.id === machineId && isOld({ id }))) return false;
  return setsOn(await store.everySetOf(exerciseId), { exerciseId, machineId }, true, names).length === 0;
}

/**
 * Makes the machine that a set was just logged on count as an old one, which gets the settings that were entered on it.
 * Gives the one to go on with. Once it counts as another one, this changes nothing.
 */
export function attachOld(store: Store, { setId, oldId }: { setId: string; oldId: string }): Promise<string> {
  return store.transaction(async (inside) => {
    const set = await inside.get<{ machine_id: string | null }>('sets', setId);
    if (!set || set.machine_id === null) throw new Error(`No set ${setId} on a machine`);
    const names = await inside.machineNames();
    const end = names.get(set.machine_id)?.id ?? set.machine_id;
    if (end !== set.machine_id) return end;
    const old = names.get(oldId)?.id ?? oldId;
    await inside.mergeMachines(set.machine_id, old);
    const { name, note, unit, step, step_unit, plates, empty_weight, empty_unit } = (await inside.get<Machine>('machines', set.machine_id))!;
    const entered = {
      ...(name !== null && { name }), ...(note && { note }), ...(unit !== null && { unit }),
      ...(step !== null && { step, step_unit }), ...(plates !== null && { plates }), ...(empty_weight && { empty_weight, empty_unit }),
    };
    if (Object.keys(entered).length > 0) await inside.put('machines', { id: old, ...entered });
    return old;
  });
}

export async function oldMachines(store: Store, exerciseId: string, unit: Unit, today: LocalDate): Promise<OldMachine[]> {
  const old = (await store.machinesAt(exerciseId, null)).filter(isOld);
  return Promise.all(old.map(async ({ id, name }) => {
    const last = await lastOn(store, { exerciseId, machineId: id }, unit);
    return { id, name: capital(name ?? 'Without a name'), last: last ? [`Last time ${dateText(last.date, today)}`, last.text] : [] };
  }));
}
