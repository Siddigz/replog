import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { stillOpen } from '../view/openWorkout';
import { useApp } from './app';

const MINUTE = 60_000;

/**
 * For a screen about the workout in progress. `now` is the time, new with every minute of the workout. When the workout
 * ends by itself, this goes Home, which says so. `leave` goes Home after some work, such as ending the workout; more
 * calls do nothing meanwhile, and when the work fails, the screen stays and the error is passed on.
 */
export function useOpenWorkout(workoutId: string): { now: number; leave(work: () => Promise<unknown>): Promise<void> } {
  const app = useApp();
  const router = useRouter();
  const [now, setNow] = useState(() => app.now());
  const leaving = useRef(false);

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
        app.forHome = { message: 'Workout ended after 2 hours without a set' };
        router.dismissTo('/');
        return;
      }
      const past = open ? Math.max(0, app.now() - open.started_at) % MINUTE : 0;
      timer = setTimeout(() => { void check(); }, MINUTE - past);
    };

    leaving.current = false;
    if (AppState.currentState === 'active') void check();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
      else stop();
    });
    return () => {
      stop();
      listener.remove();
    };
  }, [app, router, workoutId]));

  const leave = async (work: () => Promise<unknown>) => {
    if (leaving.current) return;
    leaving.current = true;
    try {
      await work();
      router.dismissTo('/');
    } catch (error) {
      leaving.current = false;
      throw error;
    }
  };
  return { now, leave };
}
