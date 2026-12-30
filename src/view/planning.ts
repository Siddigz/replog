import type { Changes } from './live';

// Planning reads the whole history, so it stays out of the way of a set that was just logged.
const AFTER_MS = 1500;

/**
 * Calls `plan` a while after opening and after the last of a burst of changes, or at once when the app is left before
 * that: timers stand still in the background. What changes in the background waits for `show(true)`, since nobody has
 * opened the app then, and planning would start the daily reminders again.
 */
export function keepPlanning(changes: Changes, plan: () => void, isOpen: boolean): { stop(): void; show(inFront: boolean): void } {
  let isInFront = isOpen;
  let isOld = true;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const planNow = () => {
    clearTimeout(timer);
    if (!isOld) return;
    isOld = false;
    plan();
  };
  const planSoon = () => {
    clearTimeout(timer);
    if (isInFront && isOld) timer = setTimeout(planNow, AFTER_MS);
  };

  const unsubscribe = changes.subscribe(() => {
    isOld = true;
    planSoon();
  });
  planSoon();
  return {
    stop() {
      clearTimeout(timer);
      unsubscribe();
    },
    show(inFront) {
      if (inFront === isInFront) return;
      isInFront = inFront;
      if (inFront) planSoon();
      else planNow();
    },
  };
}
