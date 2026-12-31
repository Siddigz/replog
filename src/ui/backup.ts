import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { watchOnline } from '../device/backup';
import type { BackupState } from '../view/backup';
import { useApp } from './app';
import type { App } from './app';
import { useLive } from './live';

const MINUTE = 60_000;

/** Runs the online backup when the app opens, comes to the front or is online again, and before it is left. */
export function useBackups(app: App | null): void {
  useEffect(() => {
    if (!app) return;
    const { backup } = app;
    // When it cannot be read whether it is on, the next opening tries again.
    backup.start().catch(() => {});
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') backup.wake();
      else if (state === 'background') backup.leave();
    });
    const stopWatching = watchOnline(backup.wake);
    return () => {
      listener.remove();
      stopWatching();
    };
  }, [app]);
}

/** Null until it is read. It follows every change, and the minutes that pass. */
export function useBackup(): BackupState | null {
  const { backup } = useApp();
  const turn = useSyncExternalStore(backup.subscribe, backup.turn);
  const [minutes, setMinutes] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setMinutes((count) => count + 1), MINUTE);
    return () => clearInterval(timer);
  }, []);
  return useLive(backup.read, `${turn} ${minutes}`).value;
}
