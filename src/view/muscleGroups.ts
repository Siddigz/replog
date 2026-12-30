// The buttons for muscles, in six groups: what is chosen in them, and what is left to choose with that.
import type { Muscle } from '../core/types';
import type { Store } from '../data/store';
import { capital } from './names';

export type MuscleGroup = 'Chest' | 'Back' | 'Arms' | 'Shoulders' | 'Legs' | 'Core';

export const MUSCLE_GROUPS: Record<MuscleGroup, readonly Muscle[]> = {
  Chest: ['chest'],
  Back: ['lats', 'middle back', 'lower back', 'traps'],
  Arms: ['biceps', 'triceps', 'forearms'],
  Shoulders: ['shoulders', 'neck'],
  Legs: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'abductors', 'adductors'],
  Core: ['abdominals', 'lower back'],
};
export const GROUPS = Object.keys(MUSCLE_GROUPS) as MuscleGroup[];

/** What an exercise can be asked to work: a muscle, or any one of a group. */
export type Area = Muscle | MuscleGroup;

const isGroup = (area: Area): area is MuscleGroup => Object.hasOwn(MUSCLE_GROUPS, area);
export const musclesOf = (area: Area): readonly Muscle[] => (isGroup(area) ? MUSCLE_GROUPS[area] : [area]);
/** The chest is one muscle, so there is nothing to open. */
export const canOpen = (group: MuscleGroup): boolean => MUSCLE_GROUPS[group].length > 1;

/** Without muscles it is any of the group. */
export interface Choice { group: MuscleGroup; muscles: readonly Muscle[] }

export interface Picked {
  /** In the order they were chosen. */
  choices: readonly Choice[];
  /** The group that shows its muscles. */
  open: MuscleGroup | null;
}

export const NOTHING: Picked = { choices: [], open: null };

const areasIn = ({ group, muscles }: Choice): readonly Area[] => (muscles.length > 0 ? muscles : canOpen(group) ? [group] : MUSCLE_GROUPS[group]);

export const areasOf = ({ choices }: Pick<Picked, 'choices'>): Area[] => [...new Set(choices.flatMap(areasIn))];

/** Chooses a muscle, or takes it off again. */
export const toggled = (muscles: readonly Muscle[], muscle: Muscle): Muscle[] =>
  (muscles.includes(muscle) ? muscles.filter((one) => one !== muscle) : [...muscles, muscle]);

/** While typing, when a second tap must not choose it again. */
export const takeOff = ({ choices, open }: Picked, group: MuscleGroup): Picked => (
  { choices: choices.filter((one) => one.group !== group), open: open === group ? null : open });

/** Chooses a group and opens it, or takes it off again. */
export function tapGroup(picked: Picked, group: MuscleGroup): Picked {
  const { choices, open } = picked;
  if (choices.some((one) => one.group === group)) return takeOff(picked, group);
  return { choices: [...choices, { group, muscles: [] }], open: canOpen(group) ? group : open };
}

/** A muscle of the open group. */
export const tapMuscle = ({ choices, open }: Picked, muscle: Muscle): Picked => (
  { open, choices: choices.map((one) => (one.group === open ? { ...one, muscles: toggled(one.muscles, muscle) } : one)) });

/** A muscle on the body. It opens nothing: the button of its group says what was chosen. */
export function tapBody(picked: Picked, muscle: Muscle): Picked {
  const { choices, open } = picked;
  const around = choices.filter(({ group }) => MUSCLE_GROUPS[group].includes(muscle));
  const listing = around.filter(({ muscles }) => muscles.includes(muscle));
  // The lower back can be chosen in two groups.
  if (listing.length > 0) {
    return listing.reduce<Picked>((now, { group, muscles }) => (muscles.length === 1 ? takeOff(now, group) : {
      ...now, choices: now.choices.map((one) => (one.group === group ? { group, muscles: toggled(muscles, muscle) } : one)),
    }), picked);
  }
  const found = around.find(({ group }) => group === open) ?? around[0];
  if (!found) {
    const group = GROUPS.find((one) => MUSCLE_GROUPS[one].includes(muscle))!;
    return { choices: [...choices, { group, muscles: canOpen(group) ? [muscle] : [] }], open };
  }
  if (!canOpen(found.group)) return takeOff(picked, found.group);
  return { choices: choices.map((one) => (one === found ? { ...one, muscles: [...one.muscles, muscle] } : one)), open };
}

/** The muscles that each exercise works, mostly or a little. */
export type Works = readonly ReadonlySet<Muscle>[];

const goTogether = (works: Works, areas: readonly Area[]): boolean =>
  works.some((one) => areas.every((area) => musclesOf(area).some((muscle) => one.has(muscle))));

export interface GroupButton { group: MuscleGroup; text: string; isChosen: boolean; isHidden: boolean }
export interface MuscleButton { muscle: Muscle; isChosen: boolean; isHidden: boolean }

/** Every group in its place. Hidden is what no exercise works together with the choice. Without `works` nothing is. */
export function groupButtons({ choices, open }: Picked, works: Works | null, order: readonly MuscleGroup[]): GroupButton[] {
  const areas = areasOf({ choices });
  return order.map((group) => {
    const choice = choices.find((one) => one.group === group);
    const muscles = open === group ? [] : choice?.muscles ?? [];
    return {
      group, isChosen: choice !== undefined,
      text: muscles.length > 1 ? `${group} (${muscles.length})` : capital(muscles[0] ?? group),
      isHidden: works !== null && areas.length > 0 && !choice && !goTogether(works, [...areas, group]),
    };
  });
}

/**
 * The muscles of the open group. Those that the other groups rule out have no place at all, so that places stay the same
 * while muscles of this one are tapped.
 */
export function muscleButtons({ choices, open }: Picked, works: Works | null): MuscleButton[] {
  if (open === null) return [];
  const chosen = choices.find(({ group }) => group === open)?.muscles ?? [];
  const others = areasOf({ choices: choices.filter(({ group }) => group !== open) });
  const all = areasOf({ choices });
  const goesWith = (areas: Area[], muscle: Muscle) =>
    works === null || chosen.includes(muscle) || areas.length === 0 || goTogether(works, [...areas, muscle]);
  return MUSCLE_GROUPS[open].filter((muscle) => goesWith(others, muscle))
    .map((muscle) => ({ muscle, isChosen: chosen.includes(muscle), isHidden: !goesWith(all, muscle) }));
}

/** On the sheet of an exercise only muscles are chosen, so a group just opens and closes. */
export function tapOnSheet(open: MuscleGroup | null, group: MuscleGroup): { open: MuscleGroup | null; muscle?: Muscle } {
  if (!canOpen(group)) return { open, muscle: MUSCLE_GROUPS[group][0] };
  return { open: open === group ? null : group };
}

/** Muscles in their groups. The lower back is in two. */
export const choicesOf = (muscles: readonly Muscle[]): Choice[] =>
  GROUPS.map((group) => ({ group, muscles: MUSCLE_GROUPS[group].filter((muscle) => muscles.includes(muscle)) }))
    .filter((choice) => choice.muscles.length > 0);

/** What to start with when an exercise is added from Find: the muscles, and a whole group to choose them from. */
export const mainMusclesOf = (picked: Picked): Muscle[] => areasOf(picked).filter((area) => !isGroup(area)) as Muscle[];
export const groupToOpen = (picked: Picked): MuscleGroup | null => areasOf(picked).find(isGroup) ?? null;

export const readWorks = async (store: Store): Promise<Works> =>
  (await store.candidates()).map(({ primary, secondary }) => new Set([...primary, ...secondary]));

/** The groups with the most sets first. */
export async function readGroupOrder(store: Store): Promise<MuscleGroup[]> {
  const [exercises, sets] = await Promise.all([store.candidates(), store.setCounts()]);
  const primary = new Map(exercises.map((one) => [one.id, one.primary]));
  const setsOf = (group: MuscleGroup) => [...sets]
    .filter(([exerciseId]) => primary.get(exerciseId)?.some((muscle) => MUSCLE_GROUPS[group].includes(muscle)))
    .reduce((sum, [, count]) => sum + count, 0);
  const counts = new Map(GROUPS.map((group) => [group, setsOf(group)]));
  return [...GROUPS].sort((a, b) => counts.get(b)! - counts.get(a)!);
}
