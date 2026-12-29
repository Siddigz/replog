// For tests: a store on a real database, with a clock that can be set.
import type { Db } from '../data/db';
import { openNodeDb } from '../data/nodeDb';
import { migrate } from '../data/schema';
import { createStore } from '../data/store';
import type { Store } from '../data/store';

export const ZONE = 'America/New_York';

/** A moment in winter in ZONE, such as '2026-03-02 18:30'. */
export const at = (time: string): number => Date.parse(`${time.replace(' ', 'T')}:00-05:00`);

export interface TestStore { db: Db; store: Store; clock: { now: number } }

export async function openTestStore(now: number): Promise<TestStore> {
  const db = openNodeDb();
  await migrate(db);
  const clock = { now };
  let ids = 0;
  const store = createStore(db, { now: () => clock.now, newId: () => `id-${++ids}` });
  await store.put('exercises', { id: 'bench', name: 'Bench', kind: 'barbell', everywhere: 1 });
  return { db, store, clock };
}

/** A workout that is over, with one set. */
export async function pastWorkout({ store }: TestStore, date: string): Promise<void> {
  const time = at(`${date} 18:00`);
  const workoutId = await store.put('workouts', { date, started_at: time, ended_at: time });
  await addSet(store, workoutId, time);
}

export async function addSet(store: Store, workoutId: string, loggedAt: number): Promise<string> {
  return store.put('sets', {
    workout_id: workoutId, exercise_id: 'bench', position: 0, weight: 100, unit: 'lb', reps: 8, logged_at: loggedAt,
  });
}
