export type SqlValue = string | number | null;

/**
 * The little of SQLite that the app needs. Separate calls wait for each other. Work inside a transaction must use
 * the `tx` it is given and stores made from that: the outer `Db` waits for the transaction to end, so using it there
 * would wait for ever. A failure anywhere inside rolls back the whole, even if it is caught on the way out.
 */
export interface Db {
  run(sql: string, params?: SqlValue[]): Promise<void>;
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  /** On a `tx` this joins the transaction that is open. */
  transaction<T>(work: (tx: Db) => Promise<T>): Promise<T>;
}
