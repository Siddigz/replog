import { useFocusEffect } from 'expo-router';
import { useCallback, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { phone } from '../device/updates';
import { createUpdater, hasOpenWorkout } from '../view/updates';
import type { Update, Updater } from '../view/updates';
import { useApp } from './app';
import type { App } from './app';

export const installed = phone.version;

const KEY = 'update';

// One for the whole app, so that every screen shows the same.
let updater: Updater | null = null;

function updaterOf(app: App): Updater {
  return updater ??= createUpdater({
    phone, now: app.now, timeZone: () => app.timeZone,
    isWorkoutOpen: () => hasOpenWorkout(app.store, app.now()),
    saved: {
      read: async () => (await app.db.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [KEY]))[0]?.value ?? null,
      write: (value) => app.db.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [KEY, value]),
    },
  });
}

/** Android then closes the app, and a workout with it. */
export const isUpdating = (): boolean => updater?.current().step === 'installing';

export function useUpdates(): { update: Update; updater: Updater } {
  const own = updaterOf(useApp());
  return { update: useSyncExternalStore(own.subscribe, own.current), updater: own };
}

/** Looks for a newer version whenever the screen that uses this comes to the front. */
export function useDailyCheck(): void {
  const own = updaterOf(useApp());
  useFocusEffect(useCallback(() => {
    void own.wake();
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') void own.wake(); });
    return () => listener.remove();
  }, [own]));
}
