interface Row { id: string; kind: string; measure: string; revised?: number }

/**
 * The new list, with `revised` counting how often an exercise was corrected since it was added. The app takes a correction
 * by that number.
 */
export function withRevisions<T extends Row>(before: T[], next: T[]): T[] {
  const old = new Map(before.map((row) => [row.id, row]));
  return next.map((row) => {
    const held = old.get(row.id);
    if (!held) return row;
    if (row.kind !== held.kind || row.measure !== held.measure) {
      throw new Error(`${row.id}: its kind and measure must stay, or sets that were done with it would be out of sight. Add another exercise instead.`);
    }
    const { revised = 0, ...rest } = held;
    const count = JSON.stringify(rest) === JSON.stringify(row) ? revised : revised + 1;
    return count === 0 ? row : { ...row, revised: count };
  });
}
