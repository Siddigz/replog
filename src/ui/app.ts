// What every screen needs: the database, the store and the clock.
import { uuid } from 'expo';
import { createContext, useContext } from 'react';
import type { Db } from '../data/db';
import { openExpoDb } from '../data/expoDb';
import { migrate } from '../data/schema';
import { createStore } from '../data/store';
import type { Store } from '../data/store';

export interface App { db: Db; store: Store; now(): number; timeZone: string }

export const AppContext = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error('useApp is used outside the app');
  return app;
}

/** Opens the database and makes it ready for use. */
export async function startApp(): Promise<App> {
  const now = () => Date.now();
  const db = await openExpoDb();
  await migrate(db);
  const store = createStore(db, { now, newId: () => uuid.v4() });
  await store.seedLibrary();
  return {
    db, store, now,
    // Read each time, since the owner can travel while the app stays open.
    get timeZone() { return Intl.DateTimeFormat().resolvedOptions().timeZone; },
  };
}
