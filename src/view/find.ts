// Finding an exercise by its name, by the name on a machine, or by a muscle.
import { daysBetween, toLocal } from '../core/dates';
import { isHome } from '../core/home';
import { bothNames, byName } from '../core/names';
import type { Kind, LocalDate, Muscle } from '../core/types';
import { usesMachines } from '../data/store';
import type { Store } from '../data/store';
import { listGyms, placeOf, withoutHome } from './gyms';
import type { Gym } from './gyms';
import { musclesOf } from './muscleGroups';
import type { Area } from './muscleGroups';
import { capital, inFileText, kindText, listText, machineNamer, musclesText } from './names';

export interface Query {
  text: string;
  /** A group stands for any of its muscles. */
  muscles: readonly Area[];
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
  /**
   * What mostly works the muscle. With several, what works all of them, mostly or a little. Everything found when none is
   * chosen.
   */
  main: Found[];
  /** What works the muscle a little. With several, what works some of them, and only when nothing works all. */
  little: Found[];
  /** With `onlyHere`, what else a search matches. */
  elsewhere: Found[];
  /** At Home with nothing added. Everything is listed then, as without `onlyHere`. */
  isHomeEmpty: boolean;
}

/** A name without what a search ignores: case, accents, spaces, hyphens and apostrophes. */
export const searchKey = (text: string): string =>
  text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\s\u2010-\u2015\u2212'’-]/g, '');

interface ExerciseRow {
  id: string; name: string; kind: Kind; common: number; primary_muscles: string; secondary_muscles: string;
}

export async function find(
  store: Store, { text, muscles, gymId, onlyHere }: Query, now: number, timeZone: string,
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
  const isHomeEmpty = isHome(gymId) && available.length === 0;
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
  const chosen = [...new Set(muscles)];
  const isSeveral = chosen.length > 1;
  const hasGroup = chosen.some((area) => musclesOf(area).length > 1);
  const rows: { found: Found; isElsewhere: boolean; isMain: boolean; works: number; mainly: number; last: LocalDate; common: number }[] = [];
  for (const { id: exerciseId, name, kind, common, ...own } of exercises) {
    const primary = JSON.parse(own.primary_muscles) as Muscle[];
    const secondary = JSON.parse(own.secondary_muscles) as Muscle[];
    const mainly = chosen.filter((area) => musclesOf(area).some((muscle) => primary.includes(muscle))).length;
    const works = chosen.filter((area) => musclesOf(area).some((muscle) => primary.includes(muscle) || secondary.includes(muscle))).length;
    if (chosen.length > 0 && works === 0) continue;
    const isMainly = mainly === chosen.length;

    const add = (machineId: string | null, here: boolean) => {
      const machine = machineId === null ? undefined : names.get(machineId);
      const isInFile = !bothNames({ id: exerciseId, name }).some(matches) && !matches(machine?.name);
      if (isInFile && !matches(machine?.inFile)) return;
      const isElsewhere = onlyHere && gymId !== null && !isHomeEmpty && !here;
      if (isElsewhere && !wanted) return;
      const { title, type } = nameOf(name, machineId);
      const kindOf = type ?? (chosen.length === 0 ? musclesText({ primary, secondary: [] }) : kindText(kind));
      // Found by nothing else, so it is said, unless it is there already.
      const inFile = inFileText(isInFile ? machine : undefined).filter((one) => !kindOf.includes(one));
      const last = lastDone.get(machineId ?? exerciseId);
      rows.push({
        found: {
          exerciseId, machineId, title,
          // Of a group it is not known yet which muscle.
          detail: isMainly && !hasGroup ? [kindOf, ...inFile].filter(Boolean).join(', ') : capital([...(type ? [type] : []), `mostly ${listText(primary)}`, ...inFile].join(', ')),
          // Travelling west can leave a workout dated after today, which counts as today.
          daysAgo: last === undefined ? null : Math.max(0, daysBetween(last, today)),
        },
        isElsewhere, isMain: isSeveral ? works === chosen.length : isMainly, works, mainly, last: last ?? '', common,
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

  // Of several muscles, what works the most comes first. Then what was done last, and then the most common.
  rows.sort((a, b) => (isSeveral ? b.works - a.works || b.mainly - a.mainly : 0)
    || (a.last === b.last ? 0 : a.last > b.last ? -1 : 1)
    || a.common - b.common || byName(a.found.title, b.found.title));
  const hasAll = rows.some(({ isMain }) => isMain);
  const of = (here: boolean, main: boolean) => rows.filter((row) => row.isElsewhere !== here && row.isMain === main).map(({ found }) => found);
  const main = of(true, true);
  return {
    isHomeEmpty, main, little: isSeveral && main.length > 0 ? [] : of(true, false),
    elsewhere: rows.filter((row) => row.isElsewhere && (!isSeveral || !hasAll || row.isMain)).map(({ found }) => found),
  };
}

const namesOf = (areas: readonly Area[]): string[] => [...new Set(areas)].map((area) => area.toLowerCase());

/** Over the main results and over the little ones. */
export function headings({ text, muscles }: Pick<Query, 'text' | 'muscles'>, isFound: boolean): { main: string; little: string } {
  const [first, ...others] = namesOf(muscles);
  const isGroup = others.length === 0 && muscles.length > 0 && musclesOf(muscles[0]).length > 1;
  if (!first) return { main: !searchKey(text) ? 'All exercises' : isFound ? 'Found' : 'Nothing found', little: '' };
  // Which muscle of a group it mostly works is on each row.
  if (isGroup) return { main: capital(first), little: `Also a little for ${first}` };
  if (others.length === 0) return { main: `Mostly ${first}`, little: `Also a little ${first}` };
  const all = [first, ...others];
  return { main: capital(listText(all)), little: capital(listText(all, 'or')) };
}

/** The gym of the workout in progress, or else the one that is chosen. */
export async function readPlace(store: Store): Promise<{ gym: Gym | null; hasGyms: boolean }> {
  const gyms = await listGyms(store);
  const gymId = await placeOf(store, gyms);
  return { gym: gyms.find(({ id }) => id === gymId) ?? null, hasGyms: withoutHome(gyms).length > 0 };
}

/** What to say in place of the main results when there are none. `only` is given only when just that one counts. */
export function nothingText(
  { text, muscles }: Pick<Query, 'text' | 'muscles'>, only: string | null, { main, little, elsewhere, isHomeEmpty }: Results,
): string | null {
  if (main.length > 0) return null;
  const gym = isHomeEmpty ? null : only;
  const isAll = little.length + elsewhere.length === 0;
  const [muscle, ...others] = namesOf(muscles);
  if (others.length > 0) {
    const place = gym !== null && (elsewhere.length > 0 || !searchKey(text)) ? ` at ${gym}` : '';
    const works = `works ${isAll ? 'any of them' : others.length === 1 ? 'both' : 'all of them'}`;
    return `Nothing${place} ${searchKey(text) ? `that ${works} is called “${text.trim()}”` : works}.`;
  }
  if (searchKey(text)) {
    const what = `${little.length > 0 ? ' mostly' : ''}${muscle ? ` for ${muscle}` : ''}`;
    const called = `is called “${text.trim()}”`;
    return elsewhere.length > 0 && little.length === 0 ? `Nothing at ${gym}${what} ${called} yet.` : `Nothing${what} ${called}.`;
  }
  const where = gym === null ? 'Nothing' : `Nothing at ${gym}`;
  return muscle ? `${where} is ${isAll ? '' : 'mostly '}for ${muscle} yet.` : `${where} yet.`;
}
