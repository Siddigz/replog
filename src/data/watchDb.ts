// For tests: sees every statement on its way to a database.
import type { Db, SqlValue } from './db';

export interface Statement { call: 'run' | 'all'; sql: string; params: SqlValue[]; inTransaction: boolean }

/** The same database, showing each statement to `see` first, also those of a transaction. An error there fails it. */
export function watchDb(db: Db, see: (statement: Statement) => void, inTransaction = false): Db {
  return {
    async run(sql, params = []) {
      see({ call: 'run', sql, params, inTransaction });
      return db.run(sql, params);
    },
    async all<T>(sql: string, params: SqlValue[] = []): Promise<T[]> {
      see({ call: 'all', sql, params, inTransaction });
      return db.all<T>(sql, params);
    },
    transaction: (work) => db.transaction((tx) => work(watchDb(tx, see, true))),
  };
}
