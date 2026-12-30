// What a machine or a bar weighs with no plates on, and the sets from before that was entered.
import type { Kind, Unit } from '../core/types';
import { convert } from '../core/units';
import type { Machine } from '../data/machines';
import type { LoggedSet, MachineName, Store } from '../data/store';
import { round } from './amounts';
import { setsOn } from './machines';
import type { Of } from './machines';
import { formatNumber } from './numbers';

/** What was added to earlier sets, for a message and to undo it. */
export interface AddedWeight {
  exerciseId: string;
  machineId: string | null;
  weight: number;
  unit: Unit;
  sets: { id: string; before: number; after: number }[];
}

// A set that had it added and was changed before that was undone still includes it. Its weight is noted under its id,
// and the note counts until the set has another weight.
const NOTE = 'includes-empty|';

/** The earlier sets that had plates on, or could have had, and do not include it already. */
export async function loadedSets(
  store: Store, sets: LoggedSet[], { exerciseId, machineId, kind }: Of & { kind: Kind }, onMachine: boolean, names: Map<string, MachineName>,
): Promise<LoggedSet[]> {
  const notes = new Map((await store.list<{ id: string; value: string | null }>('settings')).map(({ id, value }) => [id, value]));
  // Holds do not go by weight. With only the body there was nothing to put plates on.
  return setsOn(sets, { exerciseId, machineId }, onMachine, names).filter(({ id, weight, reps }) => (
    reps !== null && weight !== null && (weight > 0 || kind !== 'bodyweight') && notes.get(NOTE + id) !== JSON.stringify(weight)));
}

export async function addToSets(store: Store, loaded: LoggedSet[], weight: number, unit: Unit): Promise<AddedWeight['sets']> {
  const sets = loaded.map(({ id, weight: before, unit: from }) => (
    { id, before: before!, after: round(before! + convert(weight, unit, from ?? unit), 2) }));
  for (const { id, after } of sets) await store.put('sets', { id, weight: after });
  return sets;
}

/** Takes it off the sets that still have the weight it gave them. */
export async function takeOffSets(store: Store, sets: AddedWeight['sets']): Promise<void> {
  for (const { id, before, after } of sets) {
    const set = await store.get<{ weight: number | null }>('sets', id);
    if (set?.weight === after) await store.put('sets', { id, weight: before });
    // A deleted one can still come back as it was.
    else await store.put('settings', { id: NOTE + id, value: JSON.stringify(set ? set.weight : after) });
  }
}

/** Such as "Added 50 lb to 12 older sets". */
export const addedText = ({ weight, unit, sets }: AddedWeight): string =>
  `Added ${formatNumber(weight)} ${unit} to ${sets.length} older ${sets.length === 1 ? 'set' : 'sets'}`;

/** Takes it off the sets again. The weight with no plates on is then not entered. */
export function undoEmptyWeight(store: Store, { exerciseId, machineId, weight, sets }: AddedWeight): Promise<void> {
  return store.transaction(async (inside) => {
    if (machineId === null) {
      // Undone already.
      if (!(await inside.get<{ bar_weight: number | null }>('exercises', exerciseId))?.bar_weight) return;
      await takeOffSets(inside, sets);
      await inside.put('exercises', { id: exerciseId, bar_weight: null, bar_unit: null });
      return;
    }
    // It can have been attached to an old one since, which then got the weight as well.
    const end = (await inside.machineNames()).get(machineId)?.id ?? machineId;
    const machines: Machine[] = [];
    for (const id of new Set([machineId, end])) {
      const machine = await inside.get<Machine>('machines', id);
      if (!machine) throw new Error('This machine was deleted');
      machines.push(machine);
    }
    if (!machines[0].empty_weight) return;
    await takeOffSets(inside, sets);
    for (const { id, empty_weight } of machines) {
      if (id === machineId || empty_weight === weight) await inside.put('machines', { id, empty_weight: null, empty_unit: null });
    }
  });
}
