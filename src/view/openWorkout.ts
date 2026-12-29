import { closeStale } from '../core/visits';
import type { OpenWorkout, Store } from '../data/store';

/** Ends workouts that were left open, at their last set. One without sets is removed. */
export function closeStaleWorkouts(store: Store, now: number): Promise<void> {
  return store.transaction(async (inside) => {
    for (const { id, started_at: startedAt, last_set_at: lastSetAt } of await inside.openWorkouts()) {
      const close = closeStale({ startedAt, lastSetAt }, now);
      if (close?.empty) await inside.remove('workouts', id);
      else if (close) await inside.put('workouts', { id, ended_at: close.endedAt });
    }
  });
}

/**
 * The workout if it is still going on, after ending those that were left open. When this gives null, nothing may be
 * changed or logged in it: call this first, in the same transaction.
 */
export function stillOpen(store: Store, workoutId: string, now: number): Promise<OpenWorkout | null> {
  return store.transaction(async (inside) => {
    await closeStaleWorkouts(inside, now);
    return (await inside.openWorkouts()).find(({ id }) => id === workoutId) ?? null;
  });
}

/** The workout in progress, after ending those that were left open. */
export function currentWorkout(store: Store, now: number): Promise<OpenWorkout | null> {
  return store.transaction(async (inside) => {
    await closeStaleWorkouts(inside, now);
    return inside.openWorkout();
  });
}
