// Which machine an exercise is done on, and the questions about it.
import { gymName } from '../core/home';
import type { LocalDate, Unit } from '../core/types';
import type { Machine } from '../data/machines';
import { isMadeByUse } from '../data/store';
import type { LoggedSet, MachineChoice, MachineName, Store } from '../data/store';
import { shown } from './amounts';
import { capital, dateText, inFileText, listText, plain } from './names';
import { formatNumber } from './numbers';

/** Given as a machine: the one here without a name, which the first set logged on it makes. */
export const UNNAMED = 'unnamed';

export interface Of { exerciseId: string; machineId: string | null }

interface OnMachine { exerciseId: string; machineId: string }

export interface MachineOption { id: string; name: string; detail: string | null }

/** `gym` lists where it is, and is empty for one that is in no gym. */
export interface SameQuestion {
  machineId: string;
  name: string;
  gym: string;
  last: string[];
  /** Set for one that is at this gym already, when another with its name is added. */
  isHere?: true;
}

/** A machine from an import that is in no gym yet. */
export interface OldMachine { id: string; name: string; last: string[] }

// Made from the machine and the gym, so that one answer given twice, or on two phones, makes one machine.
export const differentId = (machineId: string, gymId: string): string => `dm|${machineId}|${gymId}`;

/** The machine that is at a gym in place of another one, since the owner said that they are different. */
export async function differentAt(
  store: Store, { exerciseId, machineId }: OnMachine, gymId: string, names: Map<string, MachineName>,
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

/**
 * What a setting is about when no machine was opened or picked. Nothing of the owner's is passed over silently: the only
 * imported machine, when that is at no gym, and otherwise they have to say which one it is. With null and nothing to pick
 * it is one that is not added yet, or the one that a set would go to.
 */
export async function machineToSet(
  store: Store, exerciseId: string, gymId: string | null, names: Map<string, MachineName>,
): Promise<{ machineId: string | null; mustPick: boolean }> {
  const usual = await chooseMachine(store, { exerciseId, machineId: null }, gymId, names);
  if (usual.machineId !== null || usual.mustPick) return { machineId: null, mustPick: usual.mustPick };
  const all = await everyMachine(store, exerciseId, names);
  const taken = await store.unnamedAt(exerciseId, gymId);
  if (all.every((id) => id === taken)) return { machineId: null, mustPick: false };
  const [first] = all;
  return all.length === 1 && isOld({ id: first }) && names.get(first)!.gyms.length === 0 ? { machineId: first, mustPick: false } : { machineId: null, mustPick: true };
}

/** Those of an exercise, at any gym or none. One joined with another is not one of its own. */
const everyMachine = async (store: Store, exerciseId: string, names: Map<string, MachineName>): Promise<string[]> =>
  (await store.list<Machine>('machines')).filter(({ id, exercise_id }) => exercise_id === exerciseId && names.get(id)?.id === id).map(({ id }) => id);

/** The sets of a workout that belong to an exercise, or to one of its machines. */
export function setsOn<S extends LoggedSet>(sets: S[], { exerciseId, machineId }: Of, onMachine: boolean, names: Map<string, MachineName>): S[] {
  const endOf = (id: string | null) => id && (names.get(id)?.id ?? id);
  return sets.filter((set) => set.exercise_id === exerciseId
    && (!onMachine || (machineId !== null && endOf(set.machine_id) === machineId)));
}

/** Every set there ever was on it, since a deleted one can come back. */
export const allSetsOn = async (store: Store, of: Of, onMachine: boolean, names: Map<string, MachineName>): Promise<LoggedSet[]> =>
  setsOn([...await store.everySetOf(of.exerciseId), ...await store.listDeleted<LoggedSet>('sets')], of, onMachine, names);

/** The import gives them these ids. One that was only taken out of its gym is in no gym either. */
export const isOld = ({ id }: Pick<MachineChoice, 'id'>): boolean => id.startsWith('fn-m-');

/** The machines to pick from, with those of other gyms when none is here. `known` leaves out the one still to be made. */
export async function readMachines(
  store: Store, { exerciseId, gymId }: { exerciseId: string; gymId: string | null }, names: Map<string, MachineName>, unit: Unit,
): Promise<{ all: MachineOption[]; known: number }> {
  const here = await store.machinesAt(exerciseId, gymId);
  const old = gymId === null ? [] : (await store.machinesAt(exerciseId, null)).filter(isOld);
  const gym = gymId === null ? null : await store.get<{ id: string; name: string }>('gyms', gymId);
  const near: { id: string; name: string | null }[] = [...here, ...old];
  const away = gymId !== null && here.length > 0 ? []
    : (await everyMachine(store, exerciseId, names)).filter((id) => !near.some((one) => one.id === id)).map((id) => names.get(id)!);
  const twins = sameNames([...near, ...away].map(({ name }) => name ?? ''));
  const options = await Promise.all([...near, ...away].map(async (machine): Promise<MachineOption> => {
    const { id, name } = machine;
    // One made while this is read is not in the names.
    const gyms = names.get(id)?.gyms ?? [];
    const isNamesake = twins.has(plain(name ?? ''));
    const parts = isOld(machine) && gyms.length === 0 ? ['imported'] : !isNamesake && away.some((one) => one.id === id) && gyms.length > 0 ? [`at ${listText(gyms)}`] : [];
    if (isNamesake) {
      parts.push(await apartText(store, { exerciseId, machineId: id }, gyms.filter((other) => !gym || other !== gymName(gym)), unit, names.get(id)));
    }
    return { id, name: name ?? 'Without a name', detail: capital(parts.join(', ')) || null };
  }));
  if (here.some(({ name }) => name === null)) return { all: options, known: options.length };
  return { all: [...options, { id: UNNAMED, name: 'Another machine', detail: 'Not added yet' }], known: options.length };
}

/** The heaviest set of a machine's last workout, such as "90 lb, 10 reps", or the longest one held. */
export async function lastOn(store: Store, of: Of, unit: Unit): Promise<{ date: LocalDate; text: string } | null> {
  const last = (await store.history({ exerciseId: of.exerciseId, machineId: of.machineId }, unit)).at(-1);
  if (!last) {
    const held = (await store.holds(of)).at(-1);
    return held ? { date: held.date, text: `${Math.max(...held.seconds)} s` } : null;
  }
  const top = last.sets.reduce((heaviest, set) => (set.weight > heaviest.weight ? set : heaviest));
  return { date: last.date, text: `${formatNumber(shown(top))} ${unit}, ${top.reps} ${top.reps === 1 ? 'rep' : 'reps'}` };
}

/** The names that more than one has, as `plain` gives them. */
export function sameNames(all: string[]): Set<string> {
  const names = all.map(plain);
  return new Set(names.filter((name, i) => names.indexOf(name) !== i));
}

/** What tells a machine from another one with its name: its name in an imported file, its other gyms, and what was done on it last. */
export async function apartText(store: Store, of: Of, gyms: string[], unit: Unit, machine?: MachineName): Promise<string> {
  const last = await lastOn(store, of, unit);
  return [...inFileText(machine), ...(gyms.length > 0 ? [`at ${listText(gyms)}`] : []), last ? `last time ${last.text}` : 'no sets yet'].join(', ');
}

export async function askAbout(
  store: Store, { exerciseId, machineId }: OnMachine, names: Map<string, MachineName>, unit: Unit,
): Promise<SameQuestion> {
  const { name, gyms } = names.get(machineId) ?? { name: null, gyms: [] };
  const last = await lastOn(store, { exerciseId, machineId }, unit);
  const gym = listText(gyms);
  const place = gym ? `at ${gym}` : '';
  return {
    machineId, name: name ?? 'Without a name', gym,
    last: [...inFileText(names.get(machineId)), ...(last ? [`Last time ${place}`.trim(), last.text] : place ? [capital(place)] : [])],
  };
}

/** Null when there is nothing to ask: it is at this gym already, or at no other one. */
export async function askSame(
  store: Store, { exerciseId, machineId }: OnMachine, gymId: string | null, names: Map<string, MachineName>, unit: Unit,
): Promise<SameQuestion | null> {
  if (gymId === null || !names.get(machineId)?.gyms.length) return null;
  if ((await store.machinesAt(exerciseId, gymId)).some(({ id }) => id === machineId)) return null;
  return askAbout(store, { exerciseId, machineId }, names, unit);
}

export function sameTitle({ machineId, name, gym, isHere }: SameQuestion): string {
  if (isHere) return `Is this the ${name} that is here already?`;
  if (gym) return `Same machine as at ${gym}?`;
  return isOld({ id: machineId }) ? `Is this your imported ${name}?` : `Is this the ${name} you had before?`;
}

/** Puts a machine in a gym, or an exercise when there is no machine to name. */
export async function placeAt(store: Store, { exerciseId, machineId }: Of, gymId: string): Promise<void> {
  const isHere = (await store.availableAt(gymId)).some(({ id }) => id === exerciseId);
  if (machineId !== null) {
    const here = (await store.machinesAt(exerciseId, gymId)).map(({ id }) => id);
    // The exercise was hidden with all of its machines, and only this one comes back.
    if (!isHere) for (const id of here) if (id !== machineId) await store.hideAt(exerciseId, id, gymId);
    if (!here.includes(machineId)) await store.put('machine_gyms', { machine_id: machineId, gym_id: gymId });
  }
  if (!isHere) await store.put('exercise_gyms', { exercise_id: exerciseId, gym_id: gymId, available: 1 });
}

type MachineRow = Machine & { brand: string | null; model: string | null };

/** What another machine of the same name starts with. The note is about the first one. */
export const settingsOf = ({ exercise_id, name, brand, model, unit, step, step_unit, plates, empty_weight, empty_unit }: MachineRow) => (
  { exercise_id, name, brand, model, unit, step, step_unit, plates, empty_weight, empty_unit });

/** The machine for a gym that is different from another one, made if needed. */
async function differentFrom(store: Store, machine: MachineRow, gymId: string, names: Map<string, MachineName>): Promise<string> {
  const id = differentId(machine.id, gymId);
  const before = names.get(id);
  if (!before) return store.put('machines', { ...settingsOf(machine), id });
  if (!before.deleted && before.id !== machine.id) return before.id;
  // It was deleted, or joined with a deleted one or with the very one it is different from. It comes back by itself, as
  // it was. Its sets include what the one it was joined with weighs with no plates on.
  const all = [...await store.list<Machine>('machines'), ...await store.listDeleted<Machine>('machines')];
  const of = (wanted: string) => all.find((one) => one.id === wanted)!;
  const { empty_weight, empty_unit } = of(id).empty_weight ? of(id) : of(before.id);
  return store.put('machines', { id, merged_into: null, empty_weight, empty_unit });
}

/**
 * Puts a machine of another gym in this one as well. When it is not the same, a new one with its name and settings goes
 * there. Gives the one to go on with. Once there is an answer, another one changes nothing.
 */
export function answerSame(
  store: Store, { machineId, gymId, same }: { machineId: string; gymId: string; same: boolean },
): Promise<string> {
  return store.transaction(async (inside) => {
    const machine = await inside.get<MachineRow>('machines', machineId);
    if (!machine) throw new Error(`No machine ${machineId}`);
    if (!await inside.get('gyms', gymId)) throw new Error('This gym was deleted');
    const exerciseId = machine.exercise_id;
    const names = await inside.machineNames();
    const settled = await differentAt(inside, { exerciseId, machineId }, gymId, names)
      ?? (await inside.machinesAt(exerciseId, gymId)).find((one) => one.id === machineId)?.id;
    if (settled) return settled;
    const id = same ? machineId : await differentFrom(inside, machine, gymId, names);
    await placeAt(inside, { exerciseId, machineId: id }, gymId);
    return id;
  });
}

/**
 * Whether the first set on a machine can have been on an old one. A setting can have made the machine before that set.
 * One that was picked, added by name or said to be different from another is known not to be. Neither is one that ever had
 * a set, since it was asked about after that.
 */
export async function canBeOld(
  store: Store, { exerciseId, machineId }: Of, gymId: string | null, names: Map<string, MachineName>,
): Promise<boolean> {
  // One that was taken out of this gym gets the set.
  const taken = machineId ?? await store.unnamedAt(exerciseId, gymId);
  if (taken === null) return true;
  const end = names.get(taken)?.id ?? taken;
  if (!isMadeByUse(end) || [...names].some(([id, one]) => one.id === end && isOld({ id }))) return false;
  return (await allSetsOn(store, { exerciseId, machineId: end }, true, names)).length === 0;
}

export async function oldMachines(store: Store, exerciseId: string, unit: Unit, today: LocalDate): Promise<OldMachine[]> {
  const old = (await store.machinesAt(exerciseId, null)).filter(isOld);
  const names = await store.machineNames();
  return Promise.all(old.map(async ({ id, name }) => {
    const last = await lastOn(store, { exerciseId, machineId: id }, unit);
    return { id, name: capital(name ?? 'Without a name'), last: [...inFileText(names.get(id)), ...(last ? [`Last time ${dateText(last.date, today)}`, last.text] : [])] };
  }));
}
