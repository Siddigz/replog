export type SqlValue = string | number | null;

/**
 * The little of SQLite that the app needs. A transaction started while one is open joins it, and
 * a failure anywhere inside rolls back the whole, even if it is caught on the way out. A joined
 * transaction cannot be told apart from an unrelated one, so writes must not overlap.
 */
export interface Db {
  run(sql: string, params?: SqlValue[]): Promise<void>;
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  transaction<T>(work: () => Promise<T>): Promise<T>;       // rolls back on error
}
