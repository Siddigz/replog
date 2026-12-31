// SQLite on the phone.
import { openDatabaseAsync } from 'expo-sqlite';
import { inFront, note } from '../device/trace';
import { watchWork } from '../view/trace';
import type { Db, SqlValue } from './db';
import { keepOpen } from './keepOpen';
import { createDb } from './queue';

// Expo gives the same connection for the same name, so it must also have the same queue.
const open = keepOpen(async (name): Promise<Db> => {
  const sqlite = await openDatabaseAsync(name);
  return createDb({
    async run(sql, params) {
      await sqlite.runAsync(sql, params);
    },
    all: <T>(sql: string, params: SqlValue[]) => sqlite.getAllAsync<T>(sql, params),
  }, watchWork(note, inFront.now));
});

export const openExpoDb = (name = 'replog.db'): Promise<Db> => open(name);
