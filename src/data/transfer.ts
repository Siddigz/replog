// Writes everything the app stores to a file, reads such a file back, and merges rows from elsewhere.
import { gymName, isHome } from '../core/home';
import { VERSION, upgrade } from './backupVersions';
import type { Tables } from './backupVersions';
import { insertRows } from './bulk';
import type { Db, SqlValue } from './db';
import { machineGroups } from './machines';
import { reviveUsed } from './revive';
import { TABLES } from './schema';
import { columnsOf, isValid, problemWith } from './values';
import type { Column } from './values';

export type Row = Record<string, SqlValue> & { id: string; updated_at: number; deleted: number };

/** The file or the rows are not from RepLog, are damaged, or are from a newer version. */
export class BadBackupError extends Error {}

interface Counts { added: number; updated: number }

const APP = 'replog';
const BATCH = 500;                               // ids in one query, well within SQLite's parameter limit

/** For a file that is none of those the app takes. */
export const NOT_KNOWN = 'RepLog does not know this file. It takes its own exports, FitNotes backups, and the CSV files of Strong and Hevy.';
const NEWER = 'This backup was made by a newer version of RepLog. Update the app to import it.';
/** `what` is for whoever looks into it. The owner reads the message. */
const damaged = (what: string): BadBackupError => new BadBackupError('This backup is damaged.', { cause: what });

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function checkRows(table: string, rows: unknown, columns: Column[]): Row[] {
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

/**
 * All columns but `dirty` as JSON, keys in order. Only ASCII, so that JavaScript and the online store's SQLite
 * put two of them in the same order.
 */
export function dataOf(row: Row, columns: Column[]): string {
  const data = Object.fromEntries(columns.map(({ name }) => name).sort().map((name) => [name, row[name]]));
  return JSON.stringify(data)
    .replace(/[^\x00-\x7f]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** Above 0 if `a` wins, below 0 if `b` does, 0 if they are equal. Every device and the online store agree. */
function compare(a: Row, b: Row, columns: Column[]): number {
  if (a.updated_at !== b.updated_at) return a.updated_at - b.updated_at;
  const [dataA, dataB] = [dataOf(a, columns), dataOf(b, columns)];
  if (dataA === dataB) return 0;
  return dataA > dataB ? 1 : -1;
}

/**
 * Writes the checked rows that win over the ones already there. With `dirty` 0, for rows that the online
 * store has, a row already there that is equal needs no more sending either.
 */
export async function writeRows(
  db: Db, table: string, rows: Row[], columns: Column[], dirty: 0 | 1,
): Promise<Counts> {
  // Only names that the database itself gave go into the SQL text.
  const names = columns.map(({ name }) => `"${name}"`);
  const update = `UPDATE "${table}" SET ${names.map((name) => `${name} = ?`).join(', ')}, dirty = ${dirty} WHERE id = ?`;

  const counts = { added: 0, updated: 0 };
  for (let start = 0; start < rows.length; start += BATCH) {
    const batch = rows.slice(start, start + BATCH);
    const found = await db.all<Row>(
      `SELECT * FROM "${table}" WHERE id IN (${batch.map(() => '?').join(', ')})`, batch.map((row) => row.id));
    const held = new Map(found.map((row) => [row.id, row]));
    const sent: string[] = [];
    const fresh: Row[] = [];
    for (const row of batch) {
      const old = held.get(row.id);
      const values = columns.map(({ name }) => row[name]);
      if (!old) {
        fresh.push({ ...row, dirty });
        continue;
      }
      const order = compare(row, old, columns);
      if (order > 0) {
        await db.run(update, [...values, row.id]);
        counts.updated++;
      } else if (order === 0 && dirty === 0 && old.dirty === 1) {
        sent.push(row.id);
      }
    }
    await insertRows(db, table, [...columns.map(({ name }) => name), 'dirty'], fresh);
    counts.added += fresh.length;
    if (sent.length > 0) {
      await db.run(`UPDATE "${table}" SET dirty = 0 WHERE id IN (${sent.map(() => '?').join(', ')})`, sent);
    }
  }
  return counts;
}

export async function mergeRows(db: Db, table: string, rows: Row[]): Promise<Counts> {
  // The table name goes into the SQL text, so only names from the schema are let through.
  if (!TABLES.includes(table)) throw new BadBackupError(`Unknown table: ${table}`);
  return db.transaction(async (tx) => {
    const columns = await columnsOf(tx, table);
    return writeRows(tx, table, checkRows(table, rows, columns), columns, 1);
  });
}

export function exportJson(db: Db): Promise<string> {
  return db.transaction(async (tx) => {
    const tables: Record<string, unknown[]> = {};
    for (const table of TABLES) {
      const names = (await columnsOf(tx, table)).map(({ name }) => `"${name}"`);
      tables[table] = await tx.all(`SELECT ${names.join(', ')} FROM "${table}" ORDER BY id`);
    }
    return JSON.stringify({ app: APP, version: VERSION, tables });
  });
}

/** The tables of a backup, brought up to date and still to be checked. */
function readTables(text: string): Record<string, unknown> {
  let file: unknown;
  try {
    // Some editors put a byte-order mark at the start of a file.
    file = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new BadBackupError(NOT_KNOWN);
  }
  if (!isObject(file) || file.app !== APP) throw new BadBackupError(NOT_KNOWN);
  const { version, tables } = file;
  if (!Number.isInteger(version) || (version as number) < 1) throw damaged('it has no valid version');
  // Before the tables are looked at, since a newer version may have other ones.
  if ((version as number) > VERSION) throw new BadBackupError(NEWER);
  if (!isObject(tables)) throw damaged('it has no tables');
  let current: Tables;
  try {
    current = upgrade(tables, version as number);
  } catch (error) {
    throw damaged(`it could not be brought up to date: ${String(error)}`);
  }
  // With the count right, a table under a wrong name leaves one missing, which is refused as not a list.
  if (Object.keys(current).length !== TABLES.length) throw damaged('it does not have the right tables');
  return current;
}

export async function importJson(db: Db, text: string): Promise<Counts> {
  const tables = readTables(text);
  return db.transaction(async (tx) => {
    const checked: { table: string; rows: Row[]; columns: Column[] }[] = [];
    for (const table of TABLES) {
      const columns = await columnsOf(tx, table);
      const rows = table === 'machines' ? withoutPhotos(tables[table]) : tables[table];
      checked.push({ table, rows: checkRows(table, rows, columns), columns });
    }

    const total = { added: 0, updated: 0 };
    for (const { table, rows, columns } of checked) {
      const { added, updated } = await writeRows(tx, table, rows, columns, 1);
      total.added += added;
      total.updated += updated;
    }
    await reviveUsed(tx);
    return total;
  });
}

type ByTable = Partial<Record<string, number>>;

/** How many rows, by table and without those with none. */
export interface Preview {
  added: ByTable;
  /** Those here that the file deletes. */
  deleted: ByTable;
  /** Those here that become what the file has. */
  updated: ByTable;
  /** Those in the file that were deleted here later, and stay so. */
  stayDeleted: ByTable;
}

/** What `importJson` would do with this file. It does it and takes all of it back, so that nothing can turn out differently. */
export async function previewJson(db: Db, text: string): Promise<Preview> {
  const preview: Preview = { added: {}, deleted: {}, updated: {}, stayDeleted: {} };
  const undo = new Error('This was only to see what it would do');
  await db.transaction(async (tx) => {
    const read = async () => new Map(await Promise.all(TABLES.map(async (table) => (
      [table, new Map((await tx.all<Row>(`SELECT * FROM "${table}"`)).map((row) => [row.id, row]))] as const))));
    const before = await read();
    await importJson(tx, text);
    const after = await read();
    const tables = readTables(text) as Record<string, Row[]>;
    for (const table of TABLES) {
      const columns = await columnsOf(tx, table);
      const count = (what: keyof Preview, id: string) => {
        // Home is no gym for the owner, so it goes with the lists.
        const as = table === 'gyms' && isHome(id) ? 'exercise_gyms' : table;
        preview[what][as] = (preview[what][as] ?? 0) + 1;
      };
      for (const [id, now] of after.get(table)!) {
        const old = before.get(table)!.get(id);
        const wasThere = old?.deleted === 0;
        if (now.deleted === 0 && !wasThere) count('added', id);
        else if (now.deleted === 1 && wasThere) count('deleted', id);
        else if (wasThere && dataOf(old, columns) !== dataOf(now, columns)) count('updated', id);
      }
      for (const { id, deleted } of tables[table]) if (deleted === 0 && after.get(table)!.get(id)!.deleted === 1) count('stayDeleted', id);
    }
    throw undo;
  }).catch((error: unknown) => { if (error !== undo) throw error; });
  return preview;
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
    `SELECT w.id AS workout, s.exercise_id AS exerciseId, w.date, w.gym_id AS gymId, g.name AS gym, e.name AS exercise,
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
    const gym = set.gym === null ? null : gymName({ id: String(set.gymId), name: String(set.gym) });
    return [set.date, gym, set.exercise, machine, number, set.weight, set.unit, set.reps, set.seconds]
      .map(field).join(',');
  });
  return ['date,gym,exercise,machine,set,weight,unit,reps,seconds', ...lines].map((line) => `${line}\r\n`).join('');
}
