// What every screen needs: the database, the store and the clock.
import { uuid } from 'expo';
import { createContext, useContext } from 'react';
import type { Db } from '../data/db';
import { openExpoDb } from '../data/expoDb';
import { nameImported } from '../data/fitnotes';
import { migrate } from '../data/schema';
import { createStore } from '../data/store';
import type { Store } from '../data/store';
import type { Unknown } from '../view/arrival';
import type { Backup } from '../view/backup';
import type { Moved } from '../view/gyms';
import { createChanges, tellWrites } from '../view/live';
import type { Changes } from '../view/live';
import { closeStaleWorkouts } from '../view/openWorkout';
import { openBackup } from '../device/backup';
import { removeLeftovers } from '../device/files';
import type { Done } from './done';

export interface App {
  db: Db;
  store: Store;
  now(): number;
  timeZone: string;
  /** Tells about every write, about the app coming back to the front, and about a new day. */
  changes: Changes;
  backup: Backup;
  /** For Home to do once, the next time it is in front: open the workout in progress, show a message, or offer to go on with the one that was ended. */
  forHome: { workoutId?: string; message?: string; endedId?: string };
  /** Where the last location was if that was at none of the gyms, for asking whether this is a new one. */
  unknown: Unknown | null;
  /** Reads the location at once, for a workout that starts. */
  locate(): void;
  /** Says that the workout in progress went to another gym by itself. */
  tellMoved(moved: Moved): void;
  /** What a screen hid or deleted before it closed, for the screen under it to tell. */
  justDone: Done | null;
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
  const file = await openExpoDb();
  const backup = openBackup(file, now, changes.notify);
  const db = tellWrites(file, () => {
    changes.notify();
    backup.changed();
  });
  await migrate(db);
  const store = createStore(db, { now, newId: () => uuid.v4() });
  await store.seedLibrary();
  await nameImported(db);
  await closeStaleWorkouts(store, now());
  try {
    removeLeftovers(now());
  } catch {
    // They are only in the way. The next start tries again.
  }
  return {
    db, store, now, changes, backup, justDone: null, unknown: null, locate: () => {}, tellMoved: () => {},
    forHome: { workoutId: (await store.openWorkout())?.id },
    // Read each time, since the owner can travel while the app stays open.
    get timeZone() { return Intl.DateTimeFormat().resolvedOptions().timeZone; },
  };
}
