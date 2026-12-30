// What the owner reads about files: what they add, what was imported and what was taken back.
import type { Imported } from '../data/fitnotes';
import type { Preview } from '../data/transfer';
import type { LocalDate } from '../core/types';

const START = 'SQLite format 3\0';

/** Whether a file that starts like this is a database, as a FitNotes backup is. An export of RepLog is text. */
export const isDatabase = (start: Uint8Array): boolean =>
  start.length >= START.length && [...START].every((letter, i) => letter.charCodeAt(0) === start[i]);

export const exportName = (kind: 'json' | 'csv', today: LocalDate): string => `replog-export-${today}.${kind}`;

const count = (number: number, one: string): string => `${number.toLocaleString('en-US')} ${one}${number === 1 ? '' : 's'}`;

const NAMES = [['workouts', 'workout'], ['sets', 'set'], ['body_weights', 'body weight'], ['gyms', 'gym'], ['machines', 'machine'], ['exercises', 'exercise']];

/** One line for each thing that a restore brings. Empty when it brings nothing. */
export function previewLines({ added, updated, isNews }: Preview): string[] {
  const lines = NAMES.flatMap(([table, name]) => (added[table] ? [count(added[table], name)] : []));
  if (['settings', 'exercise_gyms', 'machine_gyms', 'visits'].some((table) => added[table])) lines.push('Settings and lists');
  if (updated > 0) lines.push(`Changes to ${count(updated, 'thing')} already here`);
  return lines.length === 0 && isNews ? ['What was deleted there'] : lines;
}

/** Such as "120 workouts, 6,000 sets, 30 body weights". */
export function importedText({ workouts, sets, bodyWeights }: Imported): string {
  const parts = [[workouts, 'workout'], [sets, 'set'], [bodyWeights, 'body weight']] as const;
  return parts.filter(([number]) => number > 0).map(([number, one]) => count(number, one)).join(', ') || 'Nothing new';
}

export const removedText = ({ changed }: { sets: number; bodyWeights: number; changed: number }): string =>
  (changed === 0 ? 'FitNotes import removed' : `Removed, except ${count(changed, 'set')} you changed since`);
