// Writes everything the app stores to a file, reads such a file back, and merges rows from elsewhere.
import type { Db, SqlValue } from './db';
import { machineGroups } from './machines';
import { TABLES } from './schema';
import { columnsOf, isValid, problemWith } from './values';
import type { Column } from './values';

export type Row = Record<string, SqlValue> & { id: string; updated_at: number; deleted: number };

/** The file or the rows are not from RepLog, are damaged, or are from a newer version. */
export class BadBackupError extends Error {}

interface Counts { added: number; updated: number }

const APP = 'replog';
const VERSION = 1;
const BATCH = 500;                               // ids in one query, well within SQLite's parameter limit

const NOT_BACKUP = 'This file is not a RepLog backup.';
const NEWER = 'This backup was made by a newer version of RepLog. Update the app to import it.';
const damaged = (what: string): BadBackupError => new BadBackupError(`This backup is damaged: ${what}.`);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkRows(table: string, rows: unknown, columns: Column[]): Row[] {
  if (!Array.isArray(rows)) throw damaged(`the ${table} table is not a list`);
  const ids = new Set<unknown>();
  for (const row of rows as unknown[]) {
    // With the count right, a column under a wrong name leaves one missing, which fails below.
    if (!isObject(row) || Object.keys(row).length !== columns.length) {
      throw damaged(`a row in the ${table} table has the wrong columns`);
    }
    for (const column of columns) {
      if (!isValid(table, column, row[column.name])) throw damaged(`bad ${column.name} in the ${table} table`);
    }
    const problem = problemWith(table, row);
    if (problem) throw damaged(`in the ${table} table, ${problem}`);
    if (ids.has(row.id)) throw damaged(`the ${table} table has the same row twice`);
    ids.add(row.id);
  }
  return rows as Row[];
}

/** Backups made during development name a photo for each machine, which is no longer kept. */
function withoutPhotos(machines: unknown): unknown {
  if (!Array.isArray(machines)) return machines;
  return (machines as unknown[]).map((row) => {
    if (!isObject(row)) return row;
    const { photo, ...rest } = row;
    return rest;
  });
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
    // Some editors put a byte-order mark at the start of a file.
    file = JSON.parse(text.replace(/^\uFEFF/, ''));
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
      const rows = table === 'machines' ? withoutPhotos(tables[table]) : tables[table];
      checked.push({ table, rows: checkRows(table, rows, columns), columns });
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
       s.machine_id AS machineId, s.weight, s.unit, s.reps, s.seconds
     FROM sets s
     JOIN workouts w ON w.id = s.workout_id
     LEFT JOIN gyms g ON g.id = w.gym_id
     LEFT JOIN exercises e ON e.id = s.exercise_id
     WHERE s.deleted = 0 AND w.deleted = 0
     ORDER BY w.date, w.started_at, w.id, s.position, s.logged_at, s.id`);

  const machines = await machineGroups(db);

  const counted = new Map<string, number>();
  const lines = sets.map((set) => {
    const key = JSON.stringify([set.workout, set.exerciseId]);
    const number = (counted.get(key) ?? 0) + 1;
    counted.set(key, number);
    const machine = machines.get(String(set.machineId))?.end.name ?? null;
    return [set.date, set.gym, set.exercise, machine, number, set.weight, set.unit, set.reps, set.seconds]
      .map(field).join(',');
  });
  return ['date,gym,exercise,machine,set,weight,unit,reps,seconds', ...lines].map((line) => `${line}\r\n`).join('');
}
