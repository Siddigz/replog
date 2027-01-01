// At which gyms an exercise or its machine is, and switching that in its settings.
import { HOME, isHome } from '../core/home';
import type { Kind } from '../core/types';
import { usesMachines } from '../data/store';
import type { HiddenRow, Store } from '../data/store';
import { makeMachine } from './exerciseSettings';
import type { SettingsOf } from './exerciseSettings';
import { untick } from './gymList';
import { gymsKeptFrom } from './next';
import { listGyms, placesFor } from './gyms';
import { UNNAMED, isOld, machineToSet, placeAt } from './machines';

export interface Place { id: string; name: string; on: boolean }

export interface Places {
  /** Each gym, and Home as the last one. Empty without any gym. */
  all: Place[];
  /** Imported, at no gym yet, and hidden at none, so that it can be suggested at every gym. */
  isAnywhere: boolean;
}

interface Which {
  onMachine: boolean;
  /** Null for an exercise without machines, or when its machine is not added yet. */
  machineId: string | null;
  mustPick: boolean;
}

async function readOf(store: Store, { exerciseId, machineId, gymId }: SettingsOf): Promise<Which> {
  const exercise = await store.get<{ kind: Kind }>('exercises', exerciseId);
  if (!exercise) throw new Error('This exercise was deleted');
  const onMachine = usesMachines(exercise.kind);
  if (!onMachine || machineId === UNNAMED) return { onMachine, machineId: null, mustPick: false };
  const names = await store.machineNames();
  if (machineId === null) return { onMachine, ...await machineToSet(store, exerciseId, gymId, names) };
  const machine = names.get(machineId);
  if (!machine || machine.deleted) throw new Error('This machine was deleted');
  return { onMachine, machineId: machine.id, mustPick: false };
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
  const { onMachine, machineId, mustPick } = await readOf(store, of);
  const isOn = async (gymId: string): Promise<boolean> => {
    if (mustPick) return false;
    // One that is not added yet can only be here.
    if (onMachine && machineId === null && (gymId !== of.gymId || of.machineId === UNNAMED)) return false;
    if (!(await store.availableAt(gymId)).some(({ id }) => id === exerciseId)) return false;
    if (!onMachine) return !kept.has(gymId);
    return machineId === null || await isOnList(store, { exerciseId, machineId }, gymId);
  };
  const gyms = placesFor(await listGyms(store));
  const kept = onMachine ? new Set<string>() : await gymsKeptFrom(store, exerciseId, gyms.map(({ id }) => id));
  const all = await Promise.all(gyms.map(async ({ id, name }) => ({ id, name, on: await isOn(id) })));
  if (machineId === null || !isOld({ id: machineId }) || all.some(({ on }) => on)) return { all, isAnywhere: false };
  const lists = await Promise.all(gyms.map(async ({ id }) => ({ id, list: await store.listAt(id) })));
  return { all, isAnywhere: !lists.some(({ id, list }) => (isHome(id) ? list.imported : list.hidden).has(exerciseId)) };
}

/** For as long as the settings are open. */
export interface Before {
  /** The machine they were opened with. */
  opened: string | null;
  /** What was there before each place was switched on. */
  places: Map<string, HiddenRow[]>;
  /** What switching Home off changed, for an exercise without machines. */
  home: HiddenRow[];
}
export const newBefore = (opened: string | null): Before => ({ opened, places: new Map(), home: [] });

interface LinkRow { id: string; updated_at: number; deleted: number; available?: number }

/** The rows that say what is where, by their id. */
async function linksOf(store: Store): Promise<Map<string, LinkRow & Pick<HiddenRow, 'table'>>> {
  const rows = await Promise.all((['machine_gyms', 'exercise_gyms'] as const).flatMap((table) => [store.list<LinkRow>(table), store.listDeleted<LinkRow>(table)]
    .map(async (some) => (await some).map((row) => ({ ...row, table })))));
  return new Map(rows.flat().map((row) => [row.id, row]));
}

/**
 * As the tick in the list of a gym, without asking whether it is the same machine: that is what the switch says. Another one
 * there for the same exercise stays, apart. Gives the machine to go on with, which a switch can have added or chosen, and what
 * `undoHide` takes. Off after on, with the same `before`, leaves the place as it was, and so does Home on after off. Refused
 * while it is not known which machine it is about.
 */
export async function switchPlace(
  store: Store, of: SettingsOf, gymId: string, on: boolean, before: Before = newBefore(of.machineId),
): Promise<{ machineId: string | null; hidden: HiddenRow[] }> {
  const { rows, homeOff = [], ...done } = await store.transaction(async (inside) => {
    const { exerciseId } = of;
    const { onMachine, machineId: known, mustPick } = await readOf(inside, of);
    if (mustPick) throw new Error('Choose first which machine this is');
    const isOn = async () => (await readPlaces(inside, of)).all.some((place) => place.id === gymId && place.on);
    if (!on) {
      const was = before.places.get(gymId);
      if (was) {
        await inside.undoHide(was);
        // Nobody says any more that it is the one here.
        const isNone = before.opened === null && known !== null && isOld({ id: known }) && !(await inside.machineNames()).get(known)?.gyms.length;
        // At Home only, it was off here. Without Home, it has to be said.
        const hidden = !onMachine && await isOn() ? await untick(inside, { exerciseId, machineId: null }, gymId) : [];
        return { machineId: isNone ? null : known, hidden, rows: null };
      }
      if (!await isOn()) return { machineId: known, hidden: [], rows: null };
      const hasMachine = (await inside.machinesAt(exerciseId, gymId)).some(({ id }) => id === known);
      const hidden = await untick(inside, { exerciseId, machineId: hasMachine ? known : null }, gymId);
      return { machineId: known, hidden, rows: null, homeOff: !onMachine && isHome(gymId) ? hidden : [] };
    }
    if (isHome(gymId) && before.home.length > 0) {
      await inside.undoHide(before.home);
      if (await isOn()) return { machineId: known, hidden: [], rows: null };
    }
    if (!await inside.get('gyms', gymId)) {
      if (!isHome(gymId)) throw new Error('This gym was deleted');
      await inside.put('gyms', HOME);
    }
    // As any setting of a machine that is not added yet. Only marking the exercise as here needs none.
    const isNew = onMachine && known === null && (gymId !== of.gymId || of.machineId === UNNAMED);
    const old = await linksOf(inside);
    const machineId = isNew ? await makeMachine(inside, of) : known;
    if (!onMachine && (await gymsKeptFrom(inside, exerciseId, [gymId])).size > 0) await inside.put('exercise_gyms', { exercise_id: exerciseId, gym_id: gymId, available: 1 });
    await placeAt(inside, { exerciseId, machineId }, gymId);
    const rows = [...await linksOf(inside)].flatMap(([id, { table, updated_at: updatedAt }]): HiddenRow[] => {
      const was = old.get(id);
      if (was?.updated_at === updatedAt) return [];
      return [{ table, id, updatedAt, before: !was || was.deleted ? null : table === 'machine_gyms' ? {} : { available: was.available } }];
    });
    return { machineId, hidden: [], rows };
  });
  if (isHome(gymId) && (on || homeOff.length > 0)) before.home = homeOff;
  // A second time on changes nothing, and must not forget what was there.
  if (!on) before.places.delete(gymId);
  else if (rows && rows.length > 0) before.places.set(gymId, rows);
  return done;
}

/** What is switched on, in one line. */
export const placesText = ({ all }: Places): string => {
  const on = all.filter((place) => place.on);
  return on.length === 0 ? 'None' : on.length === all.length ? 'All' : on.map(({ name }) => name).join(', ');
};
