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
