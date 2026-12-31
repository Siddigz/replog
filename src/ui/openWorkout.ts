import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { stillOpen } from '../view/openWorkout';
import { useApp } from './app';
import type { App } from './app';

const MINUTE = 60_000;

/** Not knowing why the workout ended only costs the message. */
async function goHome(app: App, router: ReturnType<typeof useRouter>, workoutId: string, isUndoable = false): Promise<void> {
  if (isUndoable) app.forHome = { endedId: workoutId };
  else if (await app.store.wasLeftOpen(workoutId).catch(() => false)) app.forHome = { message: 'Workout ended after 2 hours without a set' };
  router.dismissTo('/');
}

/**
 * For a screen about the workout in progress. `now` is the time, new with every minute that is shown. When the workout
 * is no longer open, this goes Home, which says so if it ended by itself. `leave` goes Home after ending the workout, and
 * Home offers to undo that when `work` gives true. More calls do nothing meanwhile, and when the work fails, the screen
 * stays and the error is passed on.
 */
export function useOpenWorkout(workoutId: string): { now: number; leave(work: () => Promise<boolean>): Promise<void> } {
  const app = useApp();
  const router = useRouter();
  const [now, setNow] = useState(() => app.now());
  const leaving = useRef(false);
  const restart = useRef(() => {});

  useFocusEffect(useCallback(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Counts up when the timer stops, so that a check still on its way does not start it again.
    let turn = 0;
    const stop = () => {
      turn++;
      clearTimeout(timer);
    };
    const check = async () => {
      stop();
      const own = turn;
      const time = app.now();
      setNow(time);
      // When this fails, the next minute tries again.
      const open = await stillOpen(app.store, workoutId, time).catch(() => undefined);
      if (own !== turn || leaving.current) return;
      if (open === null) {
        leaving.current = true;
        await goHome(app, router, workoutId);
        return;
      }
      const since = open && (await app.store.atGymSince(workoutId).catch(() => null) ?? open.started_at);
      if (own !== turn || leaving.current) return;
      const past = since ? Math.max(0, app.now() - since) % MINUTE : 0;
      timer = setTimeout(() => { void check(); }, MINUTE - past);
    };

    leaving.current = false;
    restart.current = () => { if (AppState.currentState === 'active') void check(); };
    restart.current();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
      else stop();
    });
    return () => {
      stop();
      restart.current = () => {};
      listener.remove();
    };
  }, [app, router, workoutId]));

  const leave = async (work: () => Promise<boolean>) => {
    if (leaving.current) return;
    leaving.current = true;
    try {
      await goHome(app, router, workoutId, await work());
    } catch (error) {
      leaving.current = false;
      // A check that ended meanwhile did not set the timer again.
      restart.current();
      throw error;
    }
  };
  return { now, leave };
}
