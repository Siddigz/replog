// Node's built-in SQLite, for tests. The app brings its own.
import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';
import type { Db, SqlValue } from './db';
import { createDb } from './queue';

export function openNodeDb(path = ':memory:'): Db {
  const sqlite = new DatabaseSync(path);
  const db = createDb({
    async run(sql, params) {
      sqlite.prepare(sql).run(...params);
    },
    async all<T>(sql: string, params: SqlValue[]): Promise<T[]> {
      return sqlite.prepare(sql).all(...params).map((row) => ({ ...row }) as T);
    },
  });

  // Unlike the phone's engine, Node can tell that a call comes from inside a transaction. On the phone one that
  // does not use `tx` would hang, so here it fails.
  const inside = new AsyncLocalStorage<{ open: boolean }>();
  const check = (): void => {
    if (inside.getStore()?.open) throw new Error('Use tx inside a transaction, not the outer database');
  };
  return {
    async run(sql, params) {
      check();
      return db.run(sql, params);
    },
    async all<T>(sql: string, params?: SqlValue[]): Promise<T[]> {
      check();
      return db.all<T>(sql, params);
    },
    async transaction(work) {
      check();
      const state = { open: true };
      return db.transaction((tx) => inside.run(state, () => work(tx))).finally(() => { state.open = false; });
    },
  };
}
