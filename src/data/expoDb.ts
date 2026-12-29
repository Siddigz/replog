// SQLite on the phone.
import { openDatabaseAsync } from 'expo-sqlite';
import type { Db, SqlValue } from './db';
import { createDb } from './queue';

export async function openExpoDb(name = 'replog.db'): Promise<Db> {
  const sqlite = await openDatabaseAsync(name);
  return createDb({
    async run(sql, params) {
      await sqlite.runAsync(sql, params);
    },
    all: <T>(sql: string, params: SqlValue[]) => sqlite.getAllAsync<T>(sql, params),
  });
}
