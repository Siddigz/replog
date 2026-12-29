// The muscles in groups, as the screens name them, and how long each group has rested.
import { trainedMuscles } from './next';
import type { Candidate, DoneExercise } from './next';
import type { LocalDate, Muscle } from './types';

// Defined with the picking of the next exercise, which uses them.
export { FOCUS_MUSCLES } from './next';
export type { Focus } from './next';

export type Group = 'Legs' | 'Shoulders' | 'Arms' | 'Back' | 'Chest';

/** Listed in the order that settles ties. */
export const GROUP_MUSCLES: Record<Group, readonly Muscle[]> = {
  Legs: ['quadriceps', 'hamstrings', 'glutes', 'calves'],
  Shoulders: ['shoulders'],
  Arms: ['biceps', 'triceps'],
  Back: ['lats', 'middle back'],
  Chest: ['chest'],
};

/** Days since trained, null if never. */
export interface GroupRest { group: Group; days: number | null; muscles: { muscle: Muscle; days: number | null }[] }

const rested = (days: number | null): number => days ?? Infinity;

/**
 * The longest rested group first. A group was trained when any of its muscles was, except the arms, which
 * count as the longer rested of the two.
 */
export function groupRest(all: Candidate[], done: DoneExercise[], today: LocalDate): GroupRest[] {
  const trained = trainedMuscles(all, done, today);
  return (Object.keys(GROUP_MUSCLES) as Group[])
    .map((group) => {
      const muscles = GROUP_MUSCLES[group].map((muscle) => ({ muscle, days: trained.get(muscle)?.daysAgo ?? null }));
      const pick = group === 'Arms' ? Math.max : Math.min;
      const days = pick(...muscles.map((entry) => rested(entry.days)));
      return { group, days: days === Infinity ? null : days, muscles };
    })
    // Two never trained give NaN, which sorts as a tie. The sort is stable.
    .sort((a, b) => rested(b.days) - rested(a.days));
}
