/** Heavier than everything before, or more reps than any earlier set at the same or a heavier weight. */
export function isRecord(
  before: { weight: number; reps: number }[],
  set: { weight: number; reps: number },
): boolean {
  if (before.length === 0 || set.reps <= 0) return false;
  return before.every((earlier) => earlier.weight < set.weight || earlier.reps < set.reps);
}

export function isHoldRecord(beforeSeconds: number[], seconds: number): boolean {
  if (beforeSeconds.length === 0 || seconds <= 0) return false;
  return beforeSeconds.every((earlier) => earlier < seconds);
}
