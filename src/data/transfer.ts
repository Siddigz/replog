// Writes everything the app stores to a file, reads such a file back, and merges rows from elsewhere.
import { addDays } from '../core/dates';
import type { Kind, Measure, Muscle, Unit } from '../core/types';
import type { Db, SqlValue } from './db';
import { TABLES } from './schema';

export type Row = Record<string, SqlValue> & { id: string; updated_at: number; deleted: number };

/** The file or the rows are not from RepLog, are damaged, or are from a newer version. */
export class BadBackupError extends Error {}

interface Counts { added: number; updated: number }
interface Column { name: string; type: string; nullable: boolean }

const APP = 'replog';
const VERSION = 1;
const BATCH = 500;                               // ids in one query, well within SQLite's parameter limit

const NOT_BACKUP = 'This file is not a RepLog backup.';
const NEWER = 'This backup was made by a newer version of RepLog. Update the app to import it.';
const damaged = (what: string): BadBackupError => new BadBackupError(`This backup is damaged: ${what}.`);

// Written as records so that the compiler notices a value that is missing.
const KINDS: Record<Kind, true> = {
  barbell: true, dumbbell: true, bodyweight: true, machine: true, cable: true, other: true,
};
const MEASURES: Record<Measure, true> = { reps: true, time: true };
const UNITS: Record<Unit, true> = { lb: true, kg: true };
const MUSCLES: Record<Muscle, true> = {
  abdominals: true, abductors: true, adductors: true, biceps: true, calves: true, chest: true, forearms: true,
  glutes: true, hamstrings: true, lats: true, 'lower back': true, 'middle back': true, neck: true,
  quadriceps: true, shoulders: true, traps: true, triceps: true,
};

type Rule = (value: SqlValue) => boolean;

const within = (allowed: object): Rule => (value) => typeof value === 'string' && Object.hasOwn(allowed, value);
const flag: Rule = (value) => value === 0 || value === 1;
const day: Rule = (value) =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && addDays(value, 0) === value;

function parsed(value: SqlValue): { json: unknown } | null {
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
  kind: within(KINDS),
  measure: within(MEASURES),
  unit: within(UNITS),
  step_unit: within(UNITS),
  primary_muscles: muscles,
  secondary_muscles: muscles,
  'workouts.date': day,
  'body_weights.date': day,
  'settings.value': (value) => parsed(value) !== null,
};

/** The columns a row has in a backup: those of the table, but for `dirty`. */
async function columnsOf(db: Db, table: string): Promise<Column[]> {
  const columns = await db.all<{ name: string; type: string; required: number; pk: number }>(
    'SELECT name, type, "notnull" AS required, pk FROM pragma_table_info(?)', [table]);
  return columns
    .filter(({ name }) => name !== 'dirty')
    // SQLite does not report a text primary key as NOT NULL.
    .map(({ name, type, required, pk }) => ({ name, type, nullable: !required && !pk }));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fits(value: unknown, type: string): value is string | number {
  if (type === 'TEXT') return typeof value === 'string';
  return type === 'INTEGER' ? Number.isSafeInteger(value) : Number.isFinite(value);
}

function checkRows(table: string, rows: unknown, columns: Column[]): Row[] {
  if (!Array.isArray(rows)) throw damaged(`the ${table} table is not a list`);
  const ids = new Set<unknown>();
  for (const row of rows as unknown[]) {
    // With the count right, a column under a wrong name leaves one missing, which fails below.
    if (!isObject(row) || Object.keys(row).length !== columns.length) {
      throw damaged(`a row in the ${table} table has the wrong columns`);
    }
    for (const { name, type, nullable } of columns) {
      const value = row[name];
      const rule = RULES[`${table}.${name}`] ?? RULES[name];
      const good = value === null ? nullable : fits(value, type) && (!rule || rule(value));
      if (!good) throw damaged(`bad ${name} in the ${table} table`);
    }
    if (table === 'sets' && (row.reps === null) === (row.seconds === null)) {
      throw damaged('a set needs either reps or seconds');
    }
    if (ids.has(row.id)) throw damaged(`the ${table} table has the same row twice`);
    ids.add(row.id);
  }
  return rows as Row[];
}

/** Writes checked rows, keeping of each the newer of the two, or the one already there on a tie. */
async function write(db: Db, table: string, rows: Row[], columns: Column[]): Promise<Counts> {
  const held = new Map<string, number>();
  for (let start = 0; start < rows.length; start += BATCH) {
    const ids = rows.slice(start, start + BATCH).map((row) => row.id);
    const found = await db.all<{ id: string; updated_at: number }>(
      `SELECT id, updated_at FROM "${table}" WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);
    for (const { id, updated_at } of found) held.set(id, updated_at);
  }

  // Only names that the database itself gave go into the SQL text.
  const names = columns.map(({ name }) => `"${name}"`);
  const insert = `INSERT INTO "${table}" (${names.join(', ')}, dirty) VALUES (${names.map(() => '?').join(', ')}, 1)`;
  const update = `UPDATE "${table}" SET ${names.map((name) => `${name} = ?`).join(', ')}, dirty = 1 WHERE id = ?`;

  const counts = { added: 0, updated: 0 };
  for (const row of rows) {
    const at = held.get(row.id);
    if (at !== undefined && row.updated_at <= at) continue;
    const values = columns.map(({ name }) => row[name]);
    if (at === undefined) {
      await db.run(insert, values);
      counts.added++;
    } else {
      await db.run(update, [...values, row.id]);
      counts.updated++;
    }
  }
  return counts;
}

export async function mergeRows(db: Db, table: string, rows: Row[]): Promise<Counts> {
  // The table name goes into the SQL text, so only names from the schema are let through.
  if (!TABLES.includes(table)) throw new BadBackupError(`Unknown table: ${table}`);
  return db.transaction(async () => {
    const columns = await columnsOf(db, table);
    return write(db, table, checkRows(table, rows, columns), columns);
  });
}

export function exportJson(db: Db): Promise<string> {
  return db.transaction(async () => {
    const tables: Record<string, unknown[]> = {};
    for (const table of TABLES) {
      const names = (await columnsOf(db, table)).map(({ name }) => `"${name}"`);
      tables[table] = await db.all(`SELECT ${names.join(', ')} FROM "${table}" ORDER BY id`);
    }
    return JSON.stringify({ app: APP, version: VERSION, tables });
  });
}

/** The tables of a backup, still to be checked. */
function readTables(text: string): Record<string, unknown> {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new BadBackupError(NOT_BACKUP);
  }
  if (!isObject(file) || file.app !== APP) throw new BadBackupError(NOT_BACKUP);
  const { version, tables } = file;
  if (!Number.isInteger(version) || (version as number) < 1) throw damaged('it has no valid version');
  // Before the tables are looked at, since a newer version may have other ones.
  if ((version as number) > VERSION) throw new BadBackupError(NEWER);
  // With the count right, a table under a wrong name leaves one missing, which is refused as not a list.
  if (!isObject(tables) || Object.keys(tables).length !== TABLES.length) {
    throw damaged('it does not have the right tables');
  }
  return tables;
}

export async function importJson(db: Db, text: string): Promise<Counts> {
  const tables = readTables(text);
  return db.transaction(async () => {
    const checked: { table: string; rows: Row[]; columns: Column[] }[] = [];
    for (const table of TABLES) {
      const columns = await columnsOf(db, table);
      checked.push({ table, rows: checkRows(table, tables[table], columns), columns });
    }

    const total = { added: 0, updated: 0 };
    for (const { table, rows, columns } of checked) {
      const { added, updated } = await write(db, table, rows, columns);
      total.added += added;
      total.updated += updated;
    }
    return total;
  });
}

// A spreadsheet runs a field that starts like this as a formula.
const FORMULA = /^[=+\-@]/;

function field(value: SqlValue): string {
  if (value === null) return '';
  const text = typeof value === 'string' && FORMULA.test(value) ? `'${value}` : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** One line for each set, as described by RFC 4180. */
export async function exportCsv(db: Db): Promise<string> {
  const sets = await db.all<Record<string, SqlValue>>(
    `SELECT w.id AS workout, s.exercise_id AS exerciseId, w.date, g.name AS gym, e.name AS exercise,
       m.name AS machine, s.weight, s.unit, s.reps, s.seconds
     FROM sets s
     JOIN workouts w ON w.id = s.workout_id
     LEFT JOIN gyms g ON g.id = w.gym_id
     LEFT JOIN exercises e ON e.id = s.exercise_id
     LEFT JOIN machines m ON m.id = s.machine_id
     WHERE s.deleted = 0 AND w.deleted = 0
     ORDER BY w.date, w.started_at, w.id, s.position, s.logged_at, s.id`);

  const counted = new Map<string, number>();
  const lines = sets.map((set) => {
    const key = JSON.stringify([set.workout, set.exerciseId]);
    const number = (counted.get(key) ?? 0) + 1;
    counted.set(key, number);
    return [set.date, set.gym, set.exercise, set.machine, number, set.weight, set.unit, set.reps, set.seconds]
      .map(field).join(',');
  });
  return ['date,gym,exercise,machine,set,weight,unit,reps,seconds', ...lines].map((line) => `${line}\r\n`).join('');
}
