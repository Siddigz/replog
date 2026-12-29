import { closeStale } from '../core/visits';
import type { Store } from '../data/store';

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
