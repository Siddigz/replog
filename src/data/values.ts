// What each column may hold. Saving and importing check the same, so that whatever is stored can be restored.
import { isLocalDate } from '../core/dates';
import type { Focus } from '../core/groups';
import { canHaveHelp } from '../core/help';
import type { Kind, Measure, Muscle, Unit } from '../core/types';
import type { Db } from './db';

export interface Column { name: string; type: string; nullable: boolean }

// Written as records so that the compiler notices a value that is missing.
const KINDS: Record<Kind, true> = {
  barbell: true, dumbbell: true, bodyweight: true, machine: true, cable: true, other: true,
};
const MEASURES: Record<Measure, true> = { reps: true, time: true };
const UNITS: Record<Unit, true> = { lb: true, kg: true };
const FOCUSES: Record<Focus, true> = {
  push: true, pull: true, legs: true, upper: true, arms: true, core: true, full: true,
};
const MUSCLES: Record<Muscle, true> = {
  abdominals: true, abductors: true, adductors: true, biceps: true, calves: true, chest: true, forearms: true,
  glutes: true, hamstrings: true, lats: true, 'lower back': true, 'middle back': true, neck: true,
  quadriceps: true, shoulders: true, traps: true, triceps: true,
};

/**
 * The most characters in any text column. A row with every column this long still fits in the online store's
 * MAX_DATA, where a character can take 6 bytes, so that no row that is saved is too long to be backed up.
 */
export const MAX_TEXT = 2000;

type Rule = (value: unknown) => boolean;

const within = (allowed: object): Rule => (value) => typeof value === 'string' && Object.hasOwn(allowed, value);
const flag: Rule = (value) => value === 0 || value === 1;
// Used for number columns only, whose type is checked first.
const notNegative: Rule = (value) => (value as number) >= 0;
const positive: Rule = (value) => (value as number) > 0;
const upTo = (limit: number): Rule => (value) => Math.abs(value as number) <= limit;

function parsed(value: unknown): { json: unknown } | null {
  try {
    return { json: JSON.parse(value as string) };
  } catch {
    return null;
  }
}

const muscles: Rule = (value) => {
  const list = parsed(value)?.json;
  return Array.isArray(list) && list.every(within(MUSCLES));
};

// What a column may hold beyond its type, by column name or by table and column.
const RULES: Record<string, Rule> = {
  id: (value) => value !== '',
  deleted: flag,
  everywhere: flag,
  custom: flag,
  available: flag,
  plates: flag,
  kind: within(KINDS),
  measure: within(MEASURES),
  focus: within(FOCUSES),
  unit: within(UNITS),
  step_unit: within(UNITS),
  bar_unit: within(UNITS),
  empty_unit: within(UNITS),
  weight: notNegative,
  empty_weight: notNegative,
  reps: notNegative,
  seconds: notNegative,
  suggested_reps: notNegative,
  position: notNegative,
  common: notNegative,
  rest_seconds: notNegative,
  updated_at: notNegative,
  started_at: notNegative,
  ended_at: notNegative,
  logged_at: notNegative,
  arrived_at: notNegative,
  measured_at: notNegative,
  step: positive,
  bar_weight: positive,
  rep_min: positive,
  rep_max: positive,
  lat: upTo(90),
  lon: upTo(180),
  primary_muscles: muscles,
  secondary_muscles: muscles,
  'workouts.date': isLocalDate,
  // Below 0 it is help, which `problemWith` allows for some exercises only.
  'sets.weight': () => true,
  'body_weights.date': isLocalDate,
  'body_weights.value': positive,
  'settings.value': (value) => parsed(value) !== null,
};

/** The columns of a table that hold data, which is all of them but `dirty`. */
export async function columnsOf(db: Db, table: string): Promise<Column[]> {
  const columns = await db.all<{ name: string; type: string; required: number; pk: number }>(
    'SELECT name, type, "notnull" AS required, pk FROM pragma_table_info(?)', [table]);
  return columns
    .filter(({ name }) => name !== 'dirty')
    // SQLite does not report a text primary key as NOT NULL.
    .map(({ name, type, required, pk }) => ({ name, type, nullable: !required && !pk }));
}

function ofType(value: unknown, type: string): boolean {
  // Half an emoji would come back from a database as another character.
  if (type === 'TEXT') return typeof value === 'string' && value.length <= MAX_TEXT && value.isWellFormed();
  return type === 'INTEGER' ? Number.isSafeInteger(value) : Number.isFinite(value);
}

export function isValid(table: string, { name, type, nullable }: Column, value: unknown): boolean {
  if (value === null) return nullable;
  const rule = RULES[`${table}.${name}`] ?? RULES[name];
  return ofType(value, type) && (!rule || rule(value));
}

// Tables with one row for each pair, whose id is made from the pair so that every phone uses the same one.
const PAIRS: Record<string, { prefix: string; columns: [string, string] }> = {
  exercise_gyms: { prefix: 'eg', columns: ['exercise_id', 'gym_id'] },
  machine_gyms: { prefix: 'mg', columns: ['machine_id', 'gym_id'] },
};

/** The only id that a row of a pair table can have, or null for any other table. */
export function pairId(table: string, row: Record<string, unknown>): string | null {
  const pair = PAIRS[table];
  return pair ? [pair.prefix, ...pair.columns.map((column) => row[column])].join('|') : null;
}

/** What is wrong with a whole row whose values are each valid, or null. */
export function problemWith(table: string, row: Record<string, unknown>): string | null {
  if (table === 'sets' && (row.reps === null) === (row.seconds === null)) return 'a set has either reps or seconds';
  if (table === 'sets' && (row.weight as number) < 0 && (row.reps === null || !canHaveHelp(row.exercise_id as string))) {
    return 'a weight is below 0';
  }
  if (table === 'exercises' && (row.rep_min as number) > (row.rep_max as number)) return 'rep_min is above rep_max';
  const id = pairId(table, row);
  if (id !== null && row.id !== id) return `the id ${row.id} should be ${id}`;
  return null;
}
