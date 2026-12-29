// What every screen needs: the database, the store and the clock.
import { uuid } from 'expo';
import { createContext, useContext } from 'react';
import type { Db } from '../data/db';
import { openExpoDb } from '../data/expoDb';
import { migrate } from '../data/schema';
import { createStore } from '../data/store';
import type { HiddenRow, Store } from '../data/store';
import { createChanges, tellWrites } from '../view/live';
import type { Changes } from '../view/live';
import { closeStaleWorkouts } from '../view/openWorkout';

export interface Hidden { title: string; gymName: string; rows: HiddenRow[] }

export interface App {
  db: Db;
  store: Store;
  now(): number;
  timeZone: string;
  /** Tells about every write, about the app coming back to the front, and about a new day. */
  changes: Changes;
  /** For Home to do once, the next time it is in front: open the workout in progress, or show a message. */
  forHome: { workoutId?: string; message?: string };
  /** What the exercise screen hid at this gym before it closed, for the screen under it to tell. */
  justHidden: Hidden | null;
}

export const AppContext = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error('useApp is used outside the app');
  return app;
}

/** Opens the database and makes it ready for use. */
export async function startApp(): Promise<App> {
  const now = () => Date.now();
  const changes = createChanges();
  const db = tellWrites(await openExpoDb(), changes.notify);
  await migrate(db);
  const store = createStore(db, { now, newId: () => uuid.v4() });
  await store.seedLibrary();
  await closeStaleWorkouts(store, now());
  return {
    db, store, now, changes, justHidden: null,
    forHome: { workoutId: (await store.openWorkout())?.id },
    // Read each time, since the owner can travel while the app stays open.
    get timeZone() { return Intl.DateTimeFormat().resolvedOptions().timeZone; },
  };
}
