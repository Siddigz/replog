import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { nextMidnight } from '../core/dates';
import { closeStaleWorkouts } from '../view/openWorkout';
import type { App } from './app';
import type { Problem } from './Problem';

/**
 * When the app comes back to the front, and at midnight, closes workouts that were left open and has every screen read
 * again. Gives what went wrong with the closing.
 */
export function useWake(app: App | null): Problem | null {
  const [problem, setProblem] = useState<Problem | null>(null);

  useEffect(() => {
    if (!app) return;
    let midnight: ReturnType<typeof setTimeout>;
    const waitForMidnight = () => {
      clearTimeout(midnight);
      midnight = setTimeout(wake, nextMidnight(app.now(), app.timeZone) - app.now());
    };
    const wake = () => {
      waitForMidnight();
      closeStaleWorkouts(app.store, app.now()).then(
        () => setProblem(null),
        () => setProblem({ text: 'A workout that was left open could not be ended.', onRetry: wake }),
      ).finally(app.changes.notify);
    };

    waitForMidnight();
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') wake(); });
    return () => {
      clearTimeout(midnight);
      listener.remove();
    };
  }, [app]);

  return problem;
}
