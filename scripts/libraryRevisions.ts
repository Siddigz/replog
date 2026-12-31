import { createHash } from 'node:crypto';

interface Row { id: string; kind: string; measure: string; revised?: number }

/** By id, also of exercises that were taken out: how often it was corrected, and a digest of what it was at last. */
export type Revisions = Record<string, { revised: number; kind: string; measure: string; digest: string }>;

const digestOf = ({ revised, ...rest }: Row): string => createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 12);

/**
 * The new list, with `revised` counting how often an exercise was corrected since it was added, and what to go by the next
 * time. The app takes a correction by that number.
 */
export function withRevisions<T extends Row>(before: Revisions, next: T[]): { rows: T[]; revisions: Revisions } {
  const revisions = { ...before };
  const rows = next.map((row) => {
    const { id, kind, measure } = row;
    const held = Object.hasOwn(before, id) ? before[id] : undefined;
    if (held && (kind !== held.kind || measure !== held.measure)) {
      throw new Error(`${id}: its kind and measure must stay, or sets that were done with it would be out of sight. Add another exercise instead.`);
    }
    const digest = digestOf(row);
    const revised = held ? held.revised + (digest === held.digest ? 0 : 1) : 0;
    revisions[id] = { revised, kind, measure, digest };
    return revised === 0 ? row : { ...row, revised };
  });
  return { rows, revisions };
}

/** The ids of exercises that were changed by hand, so that phones that have the app would not get the change. */
export const strayRows = <T extends Row>(revisions: Revisions, rows: T[]): string[] =>
  rows.filter((row) => revisions[row.id]?.digest !== digestOf(row) || revisions[row.id].revised !== (row.revised ?? 0)).map(({ id }) => id);
