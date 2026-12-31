import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { watchOnline } from '../device/backup';
import type { BackupState } from '../view/backup';
import { useApp } from './app';
import type { App } from './app';
import { useLive } from './live';
import type { Live } from './live';

const MINUTE = 60_000;

/** Runs the online backup when the app opens, comes to the front or is online again, and before it is left. */
export function useBackups(app: App | null): void {
  useEffect(() => {
    if (!app) return;
    const { backup } = app;
    // When it cannot be read whether it is on, waking tries again.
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

/** It follows every change, and in front also the minutes that pass. */
export function useBackup(): Live<BackupState> {
  const { backup } = useApp();
  const turn = useSyncExternalStore(backup.subscribe, backup.turn);
  const [minutes, setMinutes] = useState(0);
  useFocusEffect(useCallback(() => {
    const pass = () => setMinutes((count) => count + 1);
    pass();
    const timer = setInterval(pass, MINUTE);
    return () => clearInterval(timer);
  }, []));
  return useLive(backup.read, `${turn} ${minutes}`);
}
