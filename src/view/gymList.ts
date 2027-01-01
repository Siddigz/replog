// What a gym has: a list to tick, and adding a machine to it.
import { isHome } from '../core/home';
import { readLabel } from '../core/labels';
import type { LabelLine, MachineLabel } from '../core/labels';
import { likeness, words } from '../core/likeness';
import { bothNames, byName, repLogName } from '../core/names';
import type { Kind, Muscle } from '../core/types';
import type { Machine } from '../data/machines';
import { usesMachines } from '../data/store';
import type { HiddenRow, Store } from '../data/store';
import { searchKey } from './find';
import { listGyms, placesFor, withoutHome } from './gyms';
import {
  answerSame, apartText, askAbout, askSame, differentAt, differentId, isOld, placeAt, sameNames, settingsOf,
} from './machines';
import type { Of, SameQuestion } from './machines';
import { capital, inFileText, kindText, listText, plain } from './names';
import { gymsKeptFrom } from './next';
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
  /** What tells it from another one with its title. */
  apart: string | null;
  /** The exercise was added by the owner. */
  own: boolean;
}

export interface GymList { name: string; yours: GymRow[]; others: GymRow[] }

/** What tells the rows of a list apart, in the order they stand. */
export type RowOrder = readonly string[];
export const rowKey = ({ exerciseId, machineId }: Of): string => machineId ?? exerciseId;

/** What stands under the title. */
export function rowText({ type, on, elsewhere, isOld: isImported, apart }: GymRow): string {
  const place = !on && isImported ? 'imported' : on || apart || elsewhere.length === 0 ? '' : `at ${listText(elsewhere)}`;
  return [type, place, apart].filter(Boolean).join(', ');
}

interface ExerciseRow { id: string; name: string; kind: Kind; common: number; custom: number; primary_muscles: string }

/**
 * The owner's machines, those at the gym first and then by name, and after them the types they have none of. Free weights
 * only come up in a search. For Home every exercise is in `yours`, with what is there first and no machines of the gyms.
 * Null without the gym.
 */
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
  const atHome = isHome(gymId);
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
    if (atHome && !takenOut.has(id)) return false;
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
  const matches = (name: string | null) => name !== null && (wanted === '' || searchKey(name).includes(wanted));
  const muscles: readonly Muscle[] | null = group && PART_MUSCLES[group];
  const yours: GymRow[] = [];
  const others: GymRow[] = [];
  /** Machines that only their name in an imported file brings up. Their row says so. */
  const byFile = new Set<string>();
  for (const { id: exerciseId, name, kind, custom, primary_muscles } of exercises.sort((a, b) => a.common - b.common || byName(a.name, b.name))) {
    const primary = JSON.parse(primary_muscles) as Muscle[];
    if (muscles && !primary.some((muscle) => muscles.includes(muscle))) continue;
    const isNamed = bothNames({ id: exerciseId, name }).some(matches);
    const row = (machineId: string | null, more: Partial<GymRow>): GymRow => ({
      exerciseId, machineId, title: name, type: capital(listText(primary)), on: isShown.has(exerciseId), elsewhere: [], isOld: false, apart: null,
      own: custom === 1, ...more,
    });
    const own = usesMachines(kind) ? [...machinesOf.get(exerciseId) ?? []].filter(isKnown) : [];
    for (const id of own) {
      const title = names.get(id)!.name;
      const isInFile = !matches(title) && !isNamed;
      if (isInFile && !matches(names.get(id)!.inFile ?? null)) continue;
      if (isInFile) byFile.add(id);
      const elsewhere = placesFor(gyms).filter((other) => other.id !== gymId && at.get(other.id)?.has(id)).map((other) => other.name);
      yours.push(row(id, {
        on: here.has(id) && isShown.has(exerciseId), elsewhere, isOld: isOld({ id }) && elsewhere.length === 0,
        ...(title !== null && { title, ...(plain(title) !== plain(name) && { type: name }) }),
      }));
    }
    // It can be marked as here before any of its machines is.
    const isMarked = isShown.has(exerciseId) && !own.some((id) => here.has(id));
    const isType = own.length === 0 || isMarked;
    if (isNamed && (usesMachines(kind) || atHome ? isType : wanted)) (atHome ? yours : others).push(row(null, {}));
  }
  const kinds = new Map(exercises.map(({ id, kind }) => [id, kind]));
  // At Home what needs the least comes first, and stays in the order of how common it is.
  const homeOrder = ({ exerciseId }: GymRow): number => {
    const kind = kinds.get(exerciseId);
    return kind === 'bodyweight' ? 0 : kind === 'dumbbell' ? 1 : 2;
  };
  yours.sort((a, b) => Number(b.on) - Number(a.on) || (atHome ? homeOrder(a) - homeOrder(b) : byName(a.title, b.title) || byName(a.elsewhere.join(), b.elsewhere.join())));
  const twins = sameNames(yours.map(({ title }) => title));
  const unit = await settings(store).get('unit');
  for (const one of yours.filter(({ title }) => twins.has(plain(title)))) {
    // Without a machine it is an exercise at Home, and another one with its name is of another kind.
    one.apart = one.machineId === null ? kindText(kinds.get(one.exerciseId)!).toLowerCase() : await apartText(store, one, one.elsewhere, unit, names.get(one.machineId));
  }
  for (const one of yours) {
    if (one.machineId !== null && byFile.has(one.machineId) && !twins.has(plain(one.title))) one.type = [one.type, ...inFileText(names.get(one.machineId))].filter(Boolean).join(', ');
  }
  return { name: gym.name, yours, others };
}

/**
 * Keeps the rows where they were, so that none moves when it is ticked. `before` is the order this gave last, with machines
 * that are gone too, in case they come back. One that is different from another takes its place, and a new one comes first.
 */
export function inOrder(rows: GymRow[], before: RowOrder, gymId: string): { rows: GymRow[]; order: RowOrder } {
  const placeOf = (row: GymRow): number => {
    const place = before.indexOf(rowKey(row));
    return place >= 0 ? place : before.findIndex((id) => differentId(id, gymId) === row.machineId);
  };
  return {
    rows: [...rows].sort((a, b) => placeOf(a) - placeOf(b)),
    order: [...rows.filter((row) => placeOf(row) < 0).map(rowKey), ...before],
  };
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
    return takeOut(inside, { exerciseId, machineId }, gymId);
  });
}

/**
 * `hideAt`, which for Home also says no at the gyms that an import kept the exercise away from, when it is at another one.
 * Without Home they would offer it.
 */
export function takeOut(store: Store, { exerciseId, machineId }: Of, gymId: string): Promise<HiddenRow[]> {
  return store.transaction(async (inside) => {
    const exercise = await inside.get<{ kind: Kind }>('exercises', exerciseId);
    const gyms = isHome(gymId) && exercise && !usesMachines(exercise.kind) ? withoutHome(await listGyms(inside)).map(({ id }) => id) : [];
    const kept = await gymsKeptFrom(inside, exerciseId, gyms);
    const isOn = async (id: string) => !kept.has(id) && (await inside.availableAt(id)).some((one) => one.id === exerciseId);
    const isElsewhere = kept.size > 0 && (await Promise.all(gyms.map(isOn))).some(Boolean);
    const hidden = await inside.hideAt(exerciseId, machineId, gymId);
    if (isElsewhere) for (const id of kept) hidden.push(...await inside.hideAt(exerciseId, null, id));
    return hidden;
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
  /** The name was given to tell it from one that is here. */
  renamed?: boolean;
}

/** The next name with a number, such as "Press 2". `taken` has names as `plain` gives them. */
function freeName(name: string, taken: Set<string>): string {
  const short = name.replace(/ \d+$/, '');
  const base = taken.has(plain(short)) ? short : name;
  let number = 2;
  while (taken.has(plain(`${base} ${number}`))) number++;
  return `${base} ${number}`;
}

export type AddResult = { id: string } | { ask: SameQuestion } | { rename: string };

/**
 * Adds one to a gym. It asks about each one of that type and name first, until the answer is in `same` or `different`. When
 * another one here has the name, it needs a name of its own, and `rename` is one to offer.
 */
export function addMachine(
  store: Store, { name, exerciseId, gymId, same, different = [], renamed = false }: NewMachine,
): Promise<AddResult> {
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
    const nameOf = (id: string) => names.get(id)!.name;
    const named = all.filter(({ id, exercise_id }) => exercise_id === exerciseId && names.get(id)!.id === id && nameOf(id) !== null);
    const called = named.filter(({ id }) => plain(nameOf(id)!) === plain(wanted));
    // An imported one is also asked about by its name in the file, which is what the owner knew it by.
    const alike = [...called, ...named.filter((one) => !called.includes(one) && plain(names.get(one.id)!.inFile ?? '') === plain(wanted))];
    const alikeHere = alike.filter(({ id }) => here.includes(id));
    const isTaken = called.some(({ id }) => here.includes(id));
    if (renamed && isTaken) throw new Refused(`There is already one called ${wanted} here`);
    const next = [...alikeHere, ...alike].find(({ id }) => !different.includes(id));
    if (next) {
      const ask = await askAbout(inside, { exerciseId, machineId: next.id }, names, await settings(inside).get('unit'));
      return { ask: alikeHere.includes(next) ? { ...ask, isHere: true } : ask };
    }
    if (isTaken) return { rename: freeName(wanted, new Set(named.map(({ id }) => plain(nameOf(id)!)))) };
    // One at another gym is the one to note as different.
    const first = all.find(({ id }) => different.includes(id) && !here.includes(id)) ?? all.find(({ id }) => id === different[0]);
    const known = first && names.get(differentId(first.id, gymId));
    // As from the list, so that it is not asked again when the first one is opened here.
    if (first && !here.includes(first.id) && (!known || known.deleted)) {
      const id = await answerSame(inside, { machineId: first.id, gymId, same: false });
      // One that was there before comes back with the name it has now.
      return { id: await inside.put('machines', { id, name: wanted }) };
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
    .sort((a, b) => a.common - b.common || byName(a.name, b.name)).map(({ id, name }) => ({ id, name }));
}

/** Those that a search finds, with the ones closest to the name on the machine first. */
export function closestTypes(types: MachineType[], name: string, text: string): MachineType[] {
  const own = words(name);
  return types.filter((type) => bothNames(type).some((one) => searchKey(one).includes(searchKey(text))))
    .map((type) => ({ type, score: Math.max(...bothNames(type).map((one) => likeness(own, words(one)))) }))
    .sort((a, b) => b.score - a.score).map(({ type }) => type);
}

/** As `readLabel`, going by what RepLog calls the types. A name that the owner gave one need not be like that on a label. */
export function readLabelFor(lines: LabelLine[], types: MachineType[]): MachineLabel<MachineType> | null {
  const label = readLabel(lines, types.map((type) => ({ type, name: repLogName(type.id) ?? type.name })));
  return label && { ...label, types: label.types.map(({ type }) => type) };
}
