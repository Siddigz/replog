// Writes many rows with few statements. On the phone each statement takes about as long as a hundred rows in it.
import type { Db, SqlValue } from './db';

const VALUES = 999;                              // in one statement, within SQLite's oldest limit

/** The rows must have been checked, and `columns` must be names of the schema. `end` can say what to do with ids that are there. */
export async function insertRows(
  db: Db, table: string, columns: readonly string[], rows: readonly Record<string, SqlValue>[], end = '',
): Promise<void> {
  const names = columns.map((name) => `"${name}"`).join(', ');
  const marks = `(${columns.map(() => '?').join(', ')})`;
  const size = Math.floor(VALUES / columns.length);
  for (let start = 0; start < rows.length; start += size) {
    const part = rows.slice(start, start + size);
    await db.run(
      `INSERT INTO "${table}" (${names}) VALUES ${part.map(() => marks).join(', ')} ${end}`,
      part.flatMap((row) => columns.map((name) => row[name])));
  }
}
