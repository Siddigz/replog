// What the owner reads about files: what they add, change and delete.
import { daysBetween, toLocal } from '../core/dates';
import type { LocalDate } from '../core/types';
import type { Db } from '../data/db';
import type { Preview } from '../data/transfer';
import { agoText } from './names';

const START = 'SQLite format 3\0';

/** Whether a file that starts like this is a database, as a FitNotes backup is. An export of RepLog is text. */
export const isDatabase = (start: Uint8Array): boolean =>
  start.length >= START.length && [...START].every((letter, i) => letter.charCodeAt(0) === start[i]);

const LARGEST = 50 * 1024 * 1024;

/** Many times what years of workouts take. A larger one could fill the memory of the phone. */
export const isTooLarge = (bytes: number): boolean => bytes > LARGEST;

// When the last whole export went to another app, on this phone only.
const LAST_EXPORT = 'last_export';

export async function noteExport(db: Db, now: number): Promise<void> {
  await db.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [LAST_EXPORT, String(now)]);
}

/** Such as "Last export: 12 days ago". */
export async function lastExportText(db: Db, now: number, timeZone: string): Promise<string> {
  const [row] = await db.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [LAST_EXPORT]);
  const day = (at: number) => toLocal(at, timeZone).date;
  const days = row ? Math.max(0, daysBetween(day(Number(row.value)), day(now))) : null;
  return `Last export: ${agoText(days, 'never').toLowerCase()}`;
}

export const exportName = (kind: 'json' | 'csv', today: LocalDate): string => `replog-export-${today}.${kind}`;

const DAY_MS = 24 * 60 * 60_000;

/** Whether an export can go. `folder` is the name of the one it is in: the time it was made. */
export const isOldExport = (folder: string, now: number): boolean => !(Math.abs(now - Number(folder)) <= DAY_MS);

const count = (number: number, one: string): string => `${number.toLocaleString('en-US')} ${one}${number === 1 ? '' : 's'}`;

const NAMES = [['workouts', 'workout'], ['sets', 'set'], ['body_weights', 'body weight'], ['gyms', 'gym'], ['machines', 'machine'], ['exercises', 'exercise']];

type Counts = Preview['added'];
const named = (counts: Counts): string[] => NAMES.flatMap(([table, name]) => (counts[table] ? [count(counts[table], name)] : []));
const sum = (counts: Counts, tables: string[]): number => tables.reduce((total, table) => total + (counts[table] ?? 0), 0);
/** What the owner does not know as things of their own. */
const LISTS = ['settings', 'exercise_gyms', 'machine_gyms', 'visits'];

/** What a restore adds, one line for each kind of thing, what else it does, and what it leaves deleted. */
export function previewLines({ added, updated, deleted, stayDeleted }: Preview): { adds: string[]; also: string[]; stay: string | null } {
  const changes = sum(updated, Object.keys(updated)) + sum(deleted, LISTS);
  const gone = named(deleted);
  const kept = sum(stayDeleted, NAMES.map(([table]) => table));
  return {
    adds: [...named(added), ...(sum(added, LISTS) > 0 ? ['Settings and lists'] : [])],
    also: [...(changes > 0 ? [`Changes ${count(changes, 'thing')} already here`] : []), ...(gone.length > 0 ? [`Deletes ${gone.join(', ')}`] : [])],
    stay: kept === 0 ? null : `${count(kept, 'thing')} in this file ${kept === 1 ? 'was deleted here later. It stays' : 'were deleted here later. They stay'} deleted.`,
  };
}
