// Node's built-in SQLite, for tests. The app brings its own.
import { DatabaseSync } from 'node:sqlite';
import type { Db, SqlValue } from './db';

/** The transaction in progress, and the first failure inside it. */
interface Open { failure?: { error: unknown } }

export function openNodeDb(path = ':memory:'): Db {
  const sqlite = new DatabaseSync(path);
  let open = null as Open | null;

  return {
    async run(sql: string, params: SqlValue[] = []): Promise<void> {
      sqlite.prepare(sql).run(...params);
    },

    async all<T>(sql: string, params: SqlValue[] = []): Promise<T[]> {
      return sqlite.prepare(sql).all(...params).map((row) => ({ ...row }) as T);
    },

    async transaction<T>(work: () => Promise<T>): Promise<T> {
      if (open) {
        const outer = open;
        try {
          return await work();
        } catch (error) {
          outer.failure ??= { error };
          throw error;
        }
      }
      sqlite.exec('BEGIN');
      const current: Open = {};
      open = current;
      try {
        const result = await work();
        if (current.failure) throw current.failure.error;
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      } finally {
        open = null;
      }
    },
  };
}
