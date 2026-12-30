// Finding an exercise by its name, by the name on a machine, or by a muscle.
import { daysBetween, toLocal } from '../core/dates';
import { byName } from '../core/names';
import type { Kind, LocalDate, Muscle } from '../core/types';
import { usesMachines } from '../data/store';
import type { Store } from '../data/store';
import { listGyms, placeOf } from './gyms';
import type { Gym } from './gyms';
import { KINDS, capital, listText, machineNamer, musclesText } from './names';

export interface Query {
  text: string;
  muscle: Muscle | null;
  /** Without a gym everything is listed. */
  gymId: string | null;
  onlyHere: boolean;
}

export interface Found {
  exerciseId: string;
  /** Null for an exercise without machines, or whose machine is not added yet. */
  machineId: string | null;
  title: string;
  detail: string;
  /** Since it was done, on this machine if it is one. Null if never. */
  daysAgo: number | null;
}

export interface Results {
  /** What mostly works the muscle, or everything found when there is none. */
  main: Found[];
  little: Found[];
  /** With `onlyHere`, what else a search matches. */
  elsewhere: Found[];
}

/** In the order of the buttons. */
export const MUSCLES: readonly Muscle[] = [
  'triceps', 'biceps', 'chest', 'shoulders', 'lats', 'middle back', 'quadriceps', 'hamstrings', 'glutes', 'calves', 'abdominals',
  'lower back', 'traps', 'forearms', 'abductors', 'adductors', 'neck',
];

/** A name without what a search ignores: case, accents, spaces, hyphens and apostrophes. */
export const searchKey = (text: string): string =>
  text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\s\u2010-\u2015\u2212'’-]/g, '');

interface ExerciseRow {
  id: string; name: string; kind: Kind; common: number; primary_muscles: string; secondary_muscles: string;
}

export async function find(
  store: Store, { text, muscle, gymId, onlyHere }: Query, now: number, timeZone: string,
): Promise<Results> {
  const today = toLocal(now, timeZone).date;
  const [exercises, available, names, machines, links, done] = await Promise.all([
    store.list<ExerciseRow>('exercises'), store.availableAt(gymId), store.machineNames(),
    store.list<{ id: string; exercise_id: string }>('machines'),
    store.list<{ machine_id: string; gym_id: string }>('machine_gyms'), store.lastDone(),
  ]);
  const endOf = (id: string) => names.get(id)?.id ?? id;
  const nameOf = machineNamer(names);
  const isHere = new Set(available.map(({ id }) => id));
  const atGym = new Set(links.filter((link) => link.gym_id === gymId).map((link) => endOf(link.machine_id)));

  const lastDone = new Map<string, LocalDate>();
  for (const { exerciseId, machineId, date } of done) {
    for (const id of machineId === null ? [exerciseId] : [exerciseId, endOf(machineId)]) {
      if (date > (lastDone.get(id) ?? '')) lastDone.set(id, date);
    }
  }
  // Merged machines count as one.
  const machinesOf = new Map<string, Set<string>>();
  for (const { id, exercise_id: exerciseId } of machines) {
    if (names.get(id)?.deleted) continue;
    machinesOf.set(exerciseId, (machinesOf.get(exerciseId) ?? new Set()).add(endOf(id)));
  }

  const wanted = searchKey(text);
  const matches = (name: string | null | undefined) => name != null && searchKey(name).includes(wanted);
  const rows: { found: Found; part: keyof Results; last: LocalDate; common: number }[] = [];
  for (const { id: exerciseId, name, kind, common, ...own } of exercises) {
    const primary = JSON.parse(own.primary_muscles) as Muscle[];
    const isMain = muscle === null || primary.includes(muscle);
    if (!isMain && !(JSON.parse(own.secondary_muscles) as Muscle[]).includes(muscle)) continue;

    const add = (machineId: string | null, here: boolean) => {
      if (!matches(name) && !(machineId !== null && matches(names.get(machineId)?.name))) return;
      const isElsewhere = onlyHere && gymId !== null && !here;
      if (isElsewhere && !wanted) return;
      const { title, type } = nameOf(name, machineId);
      const what = type ?? (muscle === null ? musclesText({ primary, secondary: [] }) : KINDS.find(({ key }) => key === kind)!.text);
      const last = lastDone.get(machineId ?? exerciseId);
      rows.push({
        found: {
          exerciseId, machineId, title,
          detail: isMain ? what : capital([...(type ? [type] : []), `mostly ${listText(primary)}`].join(', ')),
          // Travelling west can leave a workout dated after today, which counts as today.
          daysAgo: last === undefined ? null : Math.max(0, daysBetween(last, today)),
        },
        part: isElsewhere ? 'elsewhere' : isMain ? 'main' : 'little', last: last ?? '', common,
      });
    };

    const machineIds = usesMachines(kind) ? [...machinesOf.get(exerciseId) ?? []] : [];
    const here = isHere.has(exerciseId) ? machineIds.filter((id) => atGym.has(id)) : [];
    // One without a name can only be told from the others at this gym. Elsewhere the exercise stands for it.
    const others = machineIds.filter((id) => !here.includes(id) && names.get(id)?.name != null);
    here.forEach((id) => add(id, true));
    others.forEach((id) => add(id, false));
    if (gymId === null ? others.length === 0 : here.length === 0) add(null, isHere.has(exerciseId));
  }

  // What was done last comes first, then the most common.
  rows.sort((a, b) => (a.last === b.last ? 0 : a.last > b.last ? -1 : 1)
    || a.common - b.common || byName(a.found.title, b.found.title));
  const of = (part: keyof Results) => rows.filter((row) => row.part === part).map(({ found }) => found);
  return { main: of('main'), little: of('little'), elsewhere: of('elsewhere') };
}

/** The gym of the workout in progress, or else the one that is chosen. */
export async function readPlace(store: Store): Promise<{ gym: Gym | null; hasGyms: boolean }> {
  const gyms = await listGyms(store);
  const gymId = await placeOf(store, gyms);
  return { gym: gyms.find(({ id }) => id === gymId) ?? null, hasGyms: gyms.length > 0 };
}

/** What to say in place of the main results when there are none. `gym` is given only when just that one counts. */
export function nothingText(
  { text, muscle }: Pick<Query, 'text' | 'muscle'>, gym: string | null, { main, little, elsewhere }: Results,
): string | null {
  if (main.length > 0) return null;
  const isAll = little.length + elsewhere.length === 0;
  if (searchKey(text)) {
    const what = `${little.length > 0 ? ' mostly' : ''}${muscle ? ` for ${muscle}` : ''}`;
    const called = `is called “${text.trim()}”`;
    return elsewhere.length > 0 && little.length === 0 ? `Nothing at ${gym}${what} ${called} yet.` : `Nothing${what} ${called}.`;
  }
  const where = gym === null ? 'Nothing' : `Nothing at ${gym}`;
  return muscle ? `${where} is ${isAll ? '' : 'mostly '}for ${muscle} yet.` : `${where} yet.`;
}
