import type { Changes } from './live';

/** Lets everything else that waits go first, such as a tap. In the background it does not wait. */
export type Pause = () => Promise<void>;

// Planning reads the whole history, so it stays out of the way of a set that was just logged.
const AFTER_MS = 1500;

/**
 * Calls `plan` a while after opening and after the last of a burst of changes, or at once when the app is left before
 * that: timers stand still in the background. What changes in the background waits for `show(true)`, since nobody has
 * opened the app then, and planning would start the daily reminders again. A plan that is being made when the app is left
 * goes on without its pauses.
 */
export function keepPlanning(changes: Changes, plan: (pause: Pause) => void, isOpen: boolean): { stop(): void; show(inFront: boolean): void } {
  let isInFront = isOpen;
  let isOld = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const paused = new Map<ReturnType<typeof setTimeout>, () => void>();

  const pause: Pause = () => new Promise((resolve) => {
    if (!isInFront) {
      resolve();
      return;
    }
    const own = setTimeout(() => {
      paused.delete(own);
      resolve();
    }, 0);
    paused.set(own, resolve);
  });
  const goOn = () => {
    for (const [own, resolve] of paused) {
      clearTimeout(own);
      resolve();
    }
    paused.clear();
  };

  const planNow = () => {
    clearTimeout(timer);
    if (!isOld) return;
    isOld = false;
    plan(pause);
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
      goOn();
      unsubscribe();
    },
    show(inFront) {
      if (inFront === isInFront) return;
      isInFront = inFront;
      if (inFront) {
        planSoon();
        return;
      }
      goOn();
      planNow();
    },
  };
}
