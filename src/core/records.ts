import type { LocalDate } from './types';

// Converted and imported weights are slightly off, so weights closer than this count as equal.
const SAME_WEIGHT = 0.2;

/**
 * Heavier than everything before, or more reps than any earlier set at the same or a heavier weight.
 * Sets with 0 reps do not count, and neither do holds of 0 seconds below.
 */
export function isRecord(
  before: { weight: number; reps: number }[],
  set: { weight: number; reps: number },
): boolean {
  const done = before.filter((earlier) => earlier.reps > 0);
  if (done.length === 0 || set.reps <= 0) return false;
  return done.every((earlier) => set.weight - earlier.weight >= SAME_WEIGHT || earlier.reps < set.reps);
}

export function isHoldRecord(beforeSeconds: number[], seconds: number): boolean {
  const held = beforeSeconds.filter((earlier) => earlier > 0);
  if (held.length === 0 || seconds <= 0) return false;
  return held.every((earlier) => earlier < seconds);
}

/** The heaviest weight done for at least `reps` reps, and the set that did it, of `fromReps` reps. */
export interface RepBest { reps: number; weight: number; date: LocalDate; fromReps: number }

/**
 * One for each number of reps from 1 to the highest done, at most `most`. An equal weight goes to the set with
 * the fewest reps that is enough, then to the earliest.
 */
export function repBests(sets: { weight: number; reps: number; date: LocalDate }[], most = 15): RepBest[] {
  const highest = sets.reduce((reps, set) => Math.max(reps, set.reps), 0);
  return Array.from({ length: Math.min(highest, most) }, (_, index) => {
    const reps = index + 1;
    const enough = sets.filter((set) => set.reps >= reps);
    const heaviest = enough.reduce((weight, set) => Math.max(weight, set.weight), -Infinity);
    const [best] = enough
      .filter((set) => heaviest - set.weight < SAME_WEIGHT)
      .sort((a, b) => a.reps - b.reps || a.date.localeCompare(b.date));
    return { reps, weight: best.weight, date: best.date, fromReps: best.reps };
  });
}
