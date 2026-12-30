// Joining two machines that are the same one, and deleting machines and bringing them back.
import type { Kind, Unit } from '../core/types';
import type { Machine } from '../data/machines';
import { usesMachines } from '../data/store';
import type { MachineName, Store } from '../data/store';
import { addToSets, loadedSets, takeOffSets } from './emptyWeight';
import type { AddedWeight } from './emptyWeight';
import { isOld, lastOn } from './machines';
import { capital, listText, plain } from './names';
import { settings } from './settings';

const WITHOUT_NAME = 'Without a name';

export interface Joined {
  /** The one that both count as. */
  machineId: string;
  name: string;
  /** Null when they were joined already. */
  undo: { from: string; before: Partial<Machine>; added: AddedWeight | null } | null;
}

/** Whether the earlier weights of one of the two, `name`, include what the other weighs with no plates on. */
export interface EarlierQuestion { name: string; weight: number; unit: Unit }

/** With a question nothing is saved yet. */
export type JoinResult = Joined | { asks: EarlierQuestion };

// What the owner can set on a machine. Columns that go together are in one list, by the first.
const SETTINGS: (keyof Machine)[][] = [
  ['name'], ['note'], ['unit'], ['step', 'step_unit'], ['plates'], ['empty_weight', 'empty_unit'],
];
const has = (machine: Machine, column: keyof Machine): boolean =>
  machine[column] !== null && machine[column] !== '' && !(column === 'empty_weight' && machine[column] === 0);

interface Join { from: string; into: string; earlierIncluded: boolean | undefined; keepsNew: boolean }

/** `keepsNew` lets what was entered on the first one win. Otherwise it only fills in what the other one does not have. */
async function join(store: Store, { from, into, earlierIncluded, keepsNew }: Join): Promise<JoinResult> {
  const [first, second] = [await store.get<Machine>('machines', from), await store.get<Machine>('machines', into)];
  if (!first || !second) throw new Error('This machine was deleted');
  if (first.exercise_id !== second.exercise_id) throw new Error('These are different types of machine');
  const exerciseId = first.exercise_id;
  const exercise = await store.get<{ name: string; kind: Kind; bar_weight: number | null }>('exercises', exerciseId);
  if (!exercise) throw new Error('This exercise was deleted');

  // The sets of one that has it entered include it. Those of the other one may not.
  const [entered, other] = has(first, 'empty_weight') ? [first, second] : [second, first];
  const isOpen = has(entered, 'empty_weight') && !has(other, 'empty_weight') && !exercise.bar_weight;
  const loaded = !isOpen ? [] : await loadedSets(
    store, await store.everySetOf(exerciseId), { exerciseId, machineId: other.id, kind: exercise.kind }, true, await store.machineNames());
  const weight = entered.empty_weight ?? 0;
  const unit = entered.empty_unit ?? await settings(store).get('unit');
  if (loaded.length > 0 && earlierIncluded === undefined) return { asks: { name: other.name ?? exercise.name, weight, unit } };

  await store.mergeMachines(from, into);
  const columns = SETTINGS.filter(([column]) => has(first, column) && (keepsNew || !has(second, column))).flat();
  const pick = (machine: Machine) => Object.fromEntries(columns.map((column) => [column, machine[column]]));
  if (columns.length > 0) await store.put('machines', { id: into, ...pick(first) });
  const added = loaded.length > 0 && earlierIncluded === false
    ? { exerciseId, machineId: other.id, weight, unit, sets: await addToSets(store, loaded, weight, unit) } : null;
  const { name } = (await store.get<Machine>('machines', into))!;
  return { machineId: into, name: name ?? WITHOUT_NAME, undo: { from, before: pick(second), added } };
}

const already = (machine: MachineName): Joined => ({ machineId: machine.id, name: machine.name ?? WITHOUT_NAME, undo: null });

/** Makes two machines of one type count as one, known by the other. */
export function joinMachines(
  store: Store, { machineId, otherId, earlierIncluded }: { machineId: string; otherId: string; earlierIncluded?: boolean },
): Promise<JoinResult> {
  return store.transaction(async (inside) => {
    if (machineId === otherId) throw new Error('A machine cannot be joined with itself');
    const names = await inside.machineNames();
    const [from, into] = [names.get(machineId), names.get(otherId)];
    if (!from || !into || from.deleted || into.deleted) throw new Error('This machine was deleted');
    if (from.id === into.id) return already(into);
    return join(inside, { from: from.id, into: into.id, earlierIncluded, keepsNew: false });
  });
}

/**
 * Makes the machine that a set was just logged on count as an old one, which gets the settings that were entered on it.
 * Once it counts as another one, this changes nothing.
 */
export function attachOld(
  store: Store, { setId, oldId, earlierIncluded }: { setId: string; oldId: string; earlierIncluded?: boolean },
): Promise<JoinResult> {
  return store.transaction(async (inside) => {
    const set = await inside.get<{ machine_id: string | null }>('sets', setId);
    if (!set || set.machine_id === null) throw new Error(`No set ${setId} on a machine`);
    const names = await inside.machineNames();
    const end = names.get(set.machine_id);
    if (end && end.id !== set.machine_id) return already(end);
    return join(inside, { from: set.machine_id, into: names.get(oldId)?.id ?? oldId, earlierIncluded, keepsNew: true });
  });
}

/** Parts them again, each with its own settings and weights. */
export function undoJoin(store: Store, { machineId: into, undo }: Joined): Promise<void> {
  return store.transaction(async (inside) => {
    if (!undo || (await inside.get<Machine>('machines', undo.from))?.merged_into !== into) return;
    await inside.put('machines', { id: undo.from, merged_into: null });
    if (Object.keys(undo.before).length > 0 && await inside.get('machines', into)) await inside.put('machines', { ...undo.before, id: into });
    if (undo.added) await takeOffSets(inside, undo.added.sets);
  });
}

export interface JoinOption { id: string; name: string; detail: string | null }

/** The other machines of its type, those with its name first. */
export async function joinable(store: Store, machineId: string): Promise<JoinOption[]> {
  const [names, machines, unit] = await Promise.all([
    store.machineNames(), store.list<{ id: string; exercise_id: string }>('machines'), settings(store).get('unit'),
  ]);
  const own = names.get(machineId);
  const exerciseId = machines.find(({ id }) => id === own?.id)?.exercise_id;
  if (!own || exerciseId === undefined) return [];
  const others = machines.filter(({ id, exercise_id }) => exercise_id === exerciseId && id !== own.id && names.get(id)?.id === id)
    .map(({ id }) => names.get(id)!);
  const isAlike = ({ name }: MachineName) => name !== null && own.name !== null && plain(name) === plain(own.name);
  others.sort((a, b) => Number(isAlike(b)) - Number(isAlike(a)) || (a.name ?? '').localeCompare(b.name ?? '', 'en'));
  return Promise.all(others.map(async ({ id, name, gyms }) => {
    const last = await lastOn(store, { exerciseId, machineId: id }, unit);
    const place = gyms.length > 0 ? [`at ${listText(gyms)}`] : isOld({ id }) ? ['from FitNotes'] : [];
    return { id, name: name ?? WITHOUT_NAME, detail: capital([...place, ...(last ? [`last time ${last.text}`] : [])].join(', ')) || null };
  }));
}

/** The gyms that a machine is linked to, also through those joined with it. */
async function gymsOf(store: Store, machineId: string, names: Map<string, MachineName>): Promise<string[]> {
  const links = await store.list<{ machine_id: string; gym_id: string }>('machine_gyms');
  return [...new Set(links.filter((link) => names.get(link.machine_id)?.id === machineId).map((link) => link.gym_id))];
}

/** Takes its history out of sight, and that of the ones joined with it. Where it was the only one, its exercise goes too. */
export function deleteMachine(store: Store, machineId: string): Promise<void> {
  return store.transaction(async (inside) => {
    const names = await inside.machineNames();
    const end = names.get(machineId);
    if (!end || end.deleted) return;
    const { exercise_id: exerciseId } = (await inside.get<Machine>('machines', end.id))!;
    await inside.remove('machines', end.id);
    const shown = await inside.list<{ exercise_id: string; gym_id: string; available: number }>('exercise_gyms');
    for (const gymId of await gymsOf(inside, end.id, names)) {
      const isShown = shown.some((link) => link.exercise_id === exerciseId && link.gym_id === gymId && link.available === 1);
      if (isShown && (await inside.machinesAt(exerciseId, gymId)).length === 0) await inside.hideAt(exerciseId, null, gymId);
    }
  });
}

/** Puts a deleted machine back in the gyms it was in, with its sets. */
export function bringBack(store: Store, machineId: string): Promise<void> {
  return store.transaction(async (inside) => {
    const names = await inside.machineNames();
    const end = names.get(machineId);
    if (!end?.deleted) return;
    await inside.put('machines', { id: end.id });
    const { exercise_id } = (await inside.get<Machine>('machines', end.id))!;
    for (const gym_id of await gymsOf(inside, end.id, names)) await inside.put('exercise_gyms', { exercise_id, gym_id, available: 1 });
  });
}

/** Those that can come back, by name. */
export async function deletedMachines(store: Store): Promise<JoinOption[]> {
  const [names, machines, exercises, done] = await Promise.all([
    store.machineNames(), store.listDeleted<Machine>('machines'),
    store.list<{ id: string; name: string; kind: Kind }>('exercises'), store.lastDone(),
  ]);
  const used = new Set(done.map(({ machineId }) => machineId && names.get(machineId)?.id));
  return machines.flatMap(({ id, exercise_id }) => {
    const { id: end, name, gyms, deleted } = names.get(id)!;
    const exercise = exercises.find((one) => one.id === exercise_id);
    // One joined into another comes back with that one. One without a name or sets was only made by a mistake.
    if (!deleted || end !== id || !exercise || !usesMachines(exercise.kind) || (name === null && !used.has(id))) return [];
    return [{ id, name: name ?? WITHOUT_NAME, detail: capital([exercise.name, ...(gyms.length > 0 ? [`at ${listText(gyms)}`] : [])].join(', ')) }];
  }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
}
