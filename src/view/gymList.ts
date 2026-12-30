// What a gym has: a list to tick, and adding a machine to it.
import type { Kind, Muscle } from '../core/types';
import { likeness, words } from '../data/fitnotes';
import type { Machine } from '../data/machines';
import { usesMachines } from '../data/store';
import type { HiddenRow, Store } from '../data/store';
import { searchKey } from './find';
import { listGyms } from './gyms';
import { answerSame, askAbout, askSame, differentAt, differentId, isOld, placeAt, settingsOf } from './machines';
import type { Of, SameQuestion } from './machines';
import { capital, listText, plain } from './names';
import { Refused } from './refused';
import { settings } from './settings';

/** The parts of the body to filter by. Every muscle but the neck is in one. */
const PART_MUSCLES = {
  Chest: ['chest'],
  Back: ['lats', 'middle back', 'lower back', 'traps'],
  Legs: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'abductors', 'adductors'],
  Shoulders: ['shoulders'],
  Arms: ['biceps', 'triceps', 'forearms'],
  Core: ['abdominals', 'lower back'],
} satisfies Record<string, Muscle[]>;
export type Part = keyof typeof PART_MUSCLES;
export const PARTS = Object.keys(PART_MUSCLES) as Part[];

export interface GymRow {
  exerciseId: string;
  /** Null for an exercise without a machine to name, at this gym or any other. */
  machineId: string | null;
  title: string;
  /** The type of machine, or its muscles when the title says that already. */
  type: string;
  /** At this gym. */
  on: boolean;
  /** The other gyms it is at. */
  elsewhere: string[];
  /** Imported, and in no gym yet. */
  isOld: boolean;
  /** The exercise was added by the owner. */
  own: boolean;
}

export interface GymList { name: string; yours: GymRow[]; others: GymRow[] }

/** What stands under the title. */
export function rowText({ type, on, elsewhere, isOld: fromFitNotes }: GymRow): string {
  const place = on ? '' : elsewhere.length > 0 ? `at ${listText(elsewhere)}` : fromFitNotes ? 'from FitNotes' : '';
  return [type, place].filter(Boolean).join(', ');
}

interface ExerciseRow { id: string; name: string; kind: Kind; common: number; custom: number; primary_muscles: string }

/** The owner's machines by name, then the types they have none of. Free weights only come up in a search. Null without the gym. */
export async function readGym(
  store: Store, gymId: string, { text, group }: { text: string; group: Part | null },
): Promise<GymList | null> {
  const [gyms, exercises, available, names, machines, links, removed, done] = await Promise.all([
    listGyms(store), store.list<ExerciseRow>('exercises'), store.availableAt(gymId), store.machineNames(),
    store.list<{ id: string; exercise_id: string }>('machines'), store.list<{ machine_id: string; gym_id: string }>('machine_gyms'),
    store.listDeleted<{ machine_id: string; gym_id: string }>('machine_gyms'), store.lastDone(),
  ]);
  const gym = gyms.find(({ id }) => id === gymId);
  if (!gym) return null;
  const endOf = (id: string) => names.get(id)?.id ?? id;
  const isShown = new Set(available.map(({ id }) => id));
  const at = new Map<string, Set<string>>();
  for (const link of links) at.set(link.gym_id, (at.get(link.gym_id) ?? new Set()).add(endOf(link.machine_id)));
  const here = at.get(gymId) ?? new Set<string>();
  const used = new Set(done.map(({ machineId }) => machineId && endOf(machineId)));
  const takenOut = new Set(removed.filter((link) => link.gym_id === gymId).map((link) => endOf(link.machine_id)));
  // Those that the owner said are different from one that is here.
  const different = new Map([...here].flatMap((id) => gyms.map((other) => [names.get(differentId(id, other.id))?.id, id])));

  /** Whether to list a machine. */
  const isKnown = (id: string): boolean => {
    if (here.has(id)) return true;
    const { name, gyms: places } = names.get(id)!;
    // Without a name it can only be told from others at the gym it was used in.
    if (name === null) return places.length === 0 && takenOut.has(id) && used.has(id);
    // Asked about already, and another one is here in its place.
    const instead = names.get(differentId(id, gymId))?.id;
    if (instead !== undefined && instead !== id && here.has(instead)) return false;
    const other = names.get(different.get(id) ?? '')?.name;
    return other == null || plain(other) !== plain(name);
  };

  const machinesOf = new Map<string, Set<string>>();
  for (const { id, exercise_id: exerciseId } of machines) {
    if (names.get(id)?.deleted) continue;
    machinesOf.set(exerciseId, (machinesOf.get(exerciseId) ?? new Set()).add(endOf(id)));
  }

  const wanted = searchKey(text);
  const matches = (name: string | null) => name !== null && searchKey(name).includes(wanted);
  const muscles: readonly Muscle[] | null = group && PART_MUSCLES[group];
  const yours: GymRow[] = [];
  const others: GymRow[] = [];
  for (const { id: exerciseId, name, kind, custom, primary_muscles } of exercises.sort((a, b) => a.common - b.common || a.name.localeCompare(b.name, 'en'))) {
    const primary = JSON.parse(primary_muscles) as Muscle[];
    if (muscles && !primary.some((muscle) => muscles.includes(muscle))) continue;
    const row = (machineId: string | null, more: Partial<GymRow>): GymRow => ({
      exerciseId, machineId, title: name, type: capital(listText(primary)), on: isShown.has(exerciseId), elsewhere: [], isOld: false,
      own: custom === 1, ...more,
    });
    const own = usesMachines(kind) ? [...machinesOf.get(exerciseId) ?? []].filter(isKnown) : [];
    for (const id of own) {
      const title = names.get(id)!.name;
      if (!matches(title) && !matches(name)) continue;
      const elsewhere = gyms.filter((other) => other.id !== gymId && at.get(other.id)?.has(id)).map((other) => other.name);
      yours.push(row(id, {
        on: here.has(id) && isShown.has(exerciseId), elsewhere, isOld: isOld({ id }) && elsewhere.length === 0,
        ...(title !== null && { title, ...(plain(title) !== plain(name) && { type: name }) }),
      }));
    }
    // It can be marked as here before any of its machines is.
    const isMarked = isShown.has(exerciseId) && !own.some((id) => here.has(id));
    if (usesMachines(kind) ? (own.length === 0 || isMarked) && matches(name) : wanted && matches(name)) others.push(row(null, {}));
  }
  yours.sort((a, b) => a.title.localeCompare(b.title, 'en') || a.elsewhere.join().localeCompare(b.elsewhere.join(), 'en'));
  return { name: gym.name, yours, others };
}

async function check(store: Store, { exerciseId, machineId }: Of, gymId: string): Promise<void> {
  if (!await store.get('gyms', gymId)) throw new Error('This gym was deleted');
  if (!await store.get('exercises', exerciseId)) throw new Error('This exercise was deleted');
  if (machineId !== null && !await store.get('machines', machineId)) throw new Error('This machine was deleted');
}

/** Puts it at the gym. For a machine of another gym it asks first whether it is the same one, and `answerSame` saves that. */
export function tick(store: Store, { exerciseId, machineId }: Of, gymId: string): Promise<'done' | { ask: SameQuestion }> {
  return store.transaction(async (inside) => {
    await check(inside, { exerciseId, machineId }, gymId);
    if (machineId !== null) {
      const names = await inside.machineNames();
      if (await differentAt(inside, { exerciseId, machineId }, gymId, names)) return 'done';
      const ask = await askSame(inside, { exerciseId, machineId }, gymId, names, await settings(inside).get('unit'));
      if (ask) return { ask };
    }
    await placeAt(inside, { exerciseId, machineId }, gymId);
    return 'done';
  });
}

/** As "Not at this gym", which `undoHide` undoes. Gives nothing when it was not there. */
export function untick(store: Store, { exerciseId, machineId }: Of, gymId: string): Promise<HiddenRow[]> {
  return store.transaction(async (inside) => {
    if (!(await inside.availableAt(gymId)).some(({ id }) => id === exerciseId)) return [];
    if (machineId !== null && !(await inside.machinesAt(exerciseId, gymId)).some(({ id }) => id === machineId)) return [];
    return inside.hideAt(exerciseId, machineId, gymId);
  });
}

interface NewMachine {
  name: string;
  exerciseId: string;
  gymId: string;
  /** The one it turned out to be. */
  same?: string;
  /** Those it is not. */
  different?: string[];
}

/** Adds one to a gym. It asks about each one of that type and name first, until the answer is in `same` or `different`. */
export function addMachine(
  store: Store, { name, exerciseId, gymId, same, different = [] }: NewMachine,
): Promise<{ id: string } | { ask: SameQuestion }> {
  const wanted = name.trim();
  return store.transaction(async (inside) => {
    await check(inside, { exerciseId, machineId: same ?? null }, gymId);
    if (!wanted) throw new Refused('A machine needs a name');
    if (!usesMachines((await inside.get<ExerciseRow>('exercises', exerciseId))!.kind)) throw new Error('This is not a type of machine');
    if (same !== undefined) {
      await placeAt(inside, { exerciseId, machineId: same }, gymId);
      return { id: same };
    }
    const names = await inside.machineNames();
    const all = await inside.list<Parameters<typeof settingsOf>[0]>('machines');
    const here = (await inside.machinesAt(exerciseId, gymId)).map(({ id }) => id);
    const alike = all.filter(({ id, exercise_id }) => {
      const machine = names.get(id)!;
      return exercise_id === exerciseId && machine.id === id && machine.name !== null && plain(machine.name) === plain(wanted);
    }).filter(({ id }) => !different.includes(id));
    if (alike.length > 0) {
      const { id } = alike.find((one) => here.includes(one.id)) ?? alike[0];
      const ask = await askAbout(inside, { exerciseId, machineId: id }, names, await settings(inside).get('unit'));
      return { ask: here.includes(id) ? { ...ask, isHere: true } : ask };
    }
    const first = all.find(({ id }) => id === different[0]);
    const known = first && names.get(differentId(first.id, gymId));
    // As from the list, so that it is not asked again when the first one is opened here.
    if (first && !here.includes(first.id) && (!known || known.deleted)) {
      return { id: await answerSame(inside, { machineId: first.id, gymId, same: false }) };
    }
    const id = await inside.put('machines', { ...(first && settingsOf(first)), exercise_id: exerciseId, name: wanted });
    await placeAt(inside, { exerciseId, machineId: id }, gymId);
    return { id };
  });
}

export interface MachineType { id: string; name: string }

/** The exercises that are done on a machine or at a cable, the most common first. */
export async function machineTypes(store: Store): Promise<MachineType[]> {
  return (await store.list<ExerciseRow>('exercises')).filter(({ kind }) => usesMachines(kind))
    .sort((a, b) => a.common - b.common || a.name.localeCompare(b.name, 'en')).map(({ id, name }) => ({ id, name }));
}

/** Those that a search finds, with the ones closest to the name on the machine first. */
export function closestTypes(types: MachineType[], name: string, text: string): MachineType[] {
  const own = words(name);
  return types.filter((type) => searchKey(type.name).includes(searchKey(text)))
    .map((type) => ({ type, score: likeness(own, words(type.name)) }))
    .sort((a, b) => b.score - a.score).map(({ type }) => type);
}
