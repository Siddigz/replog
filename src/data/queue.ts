// Makes one SQLite connection safe for overlapping use, such as a double tap or a sync in the background.
import type { Db, SqlValue } from './db';

/** The plain calls of one connection. */
export interface RawDb {
  run(sql: string, params: SqlValue[]): Promise<void>;
  all<T>(sql: string, params: SqlValue[]): Promise<T[]>;
}

/** The `Db` for work inside a transaction, and `finish`, which waits for calls still running and ends it. */
function join(raw: RawDb): { tx: Db; finish(): Promise<void> } {
  const running = new Set<Promise<unknown>>();
  let failure: { error: unknown } | undefined;             // the first one
  let ended = false;

  function call<T>(work: () => Promise<T>): Promise<T> {
    if (ended) return Promise.reject(new Error('This transaction has ended'));
    const result = work();
    const done = result.then(() => {}, (error: unknown) => { failure ??= { error }; })
      .then(() => { running.delete(done); });
    running.add(done);
    return result;
  }

  const tx: Db = {
    run: (sql, params = []) => call(() => raw.run(sql, params)),
    all: <T>(sql: string, params: SqlValue[] = []) => call(() => raw.all<T>(sql, params)),
    transaction: (work) => call(async () => work(tx)),
  };
  return {
    tx,
    async finish() {
      // One that comes after the end of the transaction would be saved by itself.
      while (running.size > 0) await Promise.all(running);
      ended = true;
      if (failure) throw failure.error;
    },
  };
}

/** Called with each piece of work when its turn has come, and gives what that gives. */
export type Around = <T>(what: 'saving' | 'reading', work: () => Promise<T>) => Promise<T>;

export function createDb(raw: RawDb, around: Around = (_, work) => work()): Db {
  let last: Promise<unknown> = Promise.resolve();
  let stuck: { error: unknown } | undefined;               // why the last transaction could not be rolled back

  async function rollBack(): Promise<void> {
    try {
      await raw.run('ROLLBACK', []);
      stuck = undefined;
    } catch (error) {
      // SQLite has already rolled back by itself after some failures, such as a full disk.
      stuck = /no transaction is active/.test(String(error)) ? undefined : { error };
    }
  }

  function queue<T>(what: 'saving' | 'reading', work: () => Promise<T>): Promise<T> {
    const result = last.then(() => around(what, async () => {
      // Anything run now would become part of the failed transaction.
      if (stuck) await rollBack();
      if (stuck) throw stuck.error;
      return work();
    }));
    last = result.catch(() => {});
    return result;
  }

  return {
    run: (sql, params = []) => queue('saving', () => raw.run(sql, params)),
    all: <T>(sql: string, params: SqlValue[] = []) => queue('reading', () => raw.all<T>(sql, params)),
    transaction: (work) => queue('saving', async () => {
      await raw.run('BEGIN', []);
      const { tx, finish } = join(raw);
      try {
        const result = await work(tx);
        await finish();
        await raw.run('COMMIT', []);
        return result;
      } catch (error) {
        await finish().catch(() => {});
        await rollBack();
        throw error;
      }
    }),
  };
}
