// At which gyms an exercise or its machine is, and switching that in its settings.
import { HOME, isHome } from '../core/home';
import type { Kind } from '../core/types';
import { usesMachines } from '../data/store';
import type { HiddenRow, Store } from '../data/store';
import { makeMachine } from './exerciseSettings';
import type { SettingsOf } from './exerciseSettings';
import { untick } from './gymList';
import { listGyms, placesFor } from './gyms';
import { UNNAMED, isOld, placeAt } from './machines';

export interface Place { id: string; name: string; on: boolean }

export interface Places {
  /** Each gym, and Home as the last one. Empty without any gym. */
  all: Place[];
  /** Imported, at no gym yet, and hidden at none, so that it can be suggested at every gym. */
  isAnywhere: boolean;
}

interface Which {
  onMachine: boolean;
  machineId: string | null;
  /** It is imported and at no gym, or its exercise has several of those. */
  isOld: boolean;
}

/**
 * The machine, or null for an exercise without machines or one whose machine is not added yet. Before there is one here, it is
 * about the imported one, when that is the only one without a gym.
 */
async function readOf(store: Store, { exerciseId, machineId, gymId }: SettingsOf): Promise<Which> {
  const exercise = await store.get<{ kind: Kind }>('exercises', exerciseId);
  if (!exercise) throw new Error('This exercise was deleted');
  const onMachine = usesMachines(exercise.kind);
  if (!onMachine || machineId === UNNAMED) return { onMachine, machineId: null, isOld: false };
  if (machineId === null) {
    const old = (await store.machinesAt(exerciseId, null)).filter(isOld);
    const isNone = (await store.machinesAt(exerciseId, gymId)).length === 0;
    return { onMachine, machineId: isNone && old.length === 1 ? old[0].id : null, isOld: isNone && old.length > 0 };
  }
  const machine = (await store.machineNames()).get(machineId);
  if (!machine || machine.deleted) throw new Error('This machine was deleted');
  return { onMachine, machineId: machine.id, isOld: isOld(machine) };
}

/**
 * Whether a machine is at a place where its exercise is. Version 4 put an imported one that was done at home on the list of
 * Home without its machine.
 */
async function isOnList(store: Store, { exerciseId, machineId }: { exerciseId: string; machineId: string }, gymId: string): Promise<boolean> {
  const here = await store.machinesAt(exerciseId, gymId);
  if (here.length > 0 || !isHome(gymId)) return here.some(({ id }) => id === machineId);
  return isOld({ id: machineId }) && !(await store.machineNames()).get(machineId)?.gyms.length && (await store.listAt(gymId)).imported.has(exerciseId);
}

export async function readPlaces(store: Store, of: SettingsOf): Promise<Places> {
  const { exerciseId } = of;
  const { onMachine, machineId, isOld: canBeAnywhere } = await readOf(store, of);
  const isOn = async (gymId: string): Promise<boolean> => {
    // One that is not added yet can only be here.
    if (onMachine && machineId === null && (gymId !== of.gymId || of.machineId === UNNAMED)) return false;
    if (!(await store.availableAt(gymId)).some(({ id }) => id === exerciseId)) return false;
    return machineId === null || await isOnList(store, { exerciseId, machineId }, gymId);
  };
  const gyms = placesFor(await listGyms(store));
  const all = await Promise.all(gyms.map(async ({ id, name }) => ({ id, name, on: await isOn(id) })));
  if (!canBeAnywhere || all.some(({ on }) => on)) return { all, isAnywhere: false };
  const lists = await Promise.all(gyms.map(async ({ id }) => ({ id, list: await store.listAt(id) })));
  return { all, isAnywhere: !lists.some(({ id, list }) => (isHome(id) ? list.imported : list.hidden).has(exerciseId)) };
}

/**
 * As the tick in the list of a gym, without asking whether it is the same machine: that is what the switch says. Another one
 * there for the same exercise stays, apart. Gives the machine to go on with, which a switch can have added, and what
 * `undoHide` takes.
 */
export function switchPlace(store: Store, of: SettingsOf, gymId: string, on: boolean): Promise<{ machineId: string | null; hidden: HiddenRow[] }> {
  return store.transaction(async (inside) => {
    const { exerciseId } = of;
    const { onMachine, machineId: known } = await readOf(inside, of);
    if (!on) {
      const isHere = (await readPlaces(inside, of)).all.some((place) => place.id === gymId && place.on);
      if (!isHere) return { machineId: known, hidden: [] };
      const hasMachine = (await inside.machinesAt(exerciseId, gymId)).some(({ id }) => id === known);
      return { machineId: known, hidden: await untick(inside, { exerciseId, machineId: hasMachine ? known : null }, gymId) };
    }
    if (!await inside.get('gyms', gymId)) {
      if (!isHome(gymId)) throw new Error('This gym was deleted');
      await inside.put('gyms', HOME);
    }
    // As any setting of a machine that is not added yet. Only marking the exercise as here needs none.
    const isNew = onMachine && known === null && (gymId !== of.gymId || of.machineId === UNNAMED);
    const machineId = isNew ? await makeMachine(inside, of) : known;
    await placeAt(inside, { exerciseId, machineId }, gymId);
    return { machineId, hidden: [] };
  });
}

/** What is switched on, in one line. */
export const placesText = ({ all }: Places): string => {
  const on = all.filter((place) => place.on);
  return on.length === 0 ? 'None' : on.length === all.length ? 'All' : on.map(({ name }) => name).join(', ');
};
