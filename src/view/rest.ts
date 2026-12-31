// The rest after a set.
import type { Store } from '../data/store';
import { settings } from './settings';

/** The last set of the workout in progress, of any exercise, and how long to rest after it. */
export interface Rest {
  setId: string; at: number; seconds: number;
  /** Where to go on. */
  workoutId: string; exerciseId: string; machineId: string | null;
}

/** What a new exercise has. */
const USUAL_REST = 90;

// The clock of the phone corrects itself by this much now and then. More means that it was set to another time.
const CORRECTION_MS = 5000;
// Coming back to the app later than this after the end, there is nothing left to tell.
const LATE_MS = 2000;

// The column has no room for "as in the app", so 90 stands for that. One set to 90 by hand is noted beside it.
const OWN = 'own-rest|';

/** The rest that was set for this exercise, or null when it follows the app. */
export async function ownRest(store: Store, exerciseId: string): Promise<number | null> {
  const held = (await store.get<{ rest_seconds: number }>('exercises', exerciseId))?.rest_seconds ?? USUAL_REST;
  return held !== USUAL_REST || await store.get('settings', OWN + exerciseId) ? held : null;
}

/** Null follows the app. */
export async function setOwnRest(store: Store, exerciseId: string, rest: number | null): Promise<void> {
  await store.put('exercises', { id: exerciseId, rest_seconds: rest ?? USUAL_REST });
  if (rest === USUAL_REST) await store.put('settings', { id: OWN + exerciseId, value: 'true' });
  else if (await store.get('settings', OWN + exerciseId)) await store.remove('settings', OWN + exerciseId);
}

export async function readRest(store: Store): Promise<Rest | null> {
  const workout = await store.openWorkout();
  const last = workout && (await store.setsOf(workout.id)).at(-1);
  if (!last || last.logged_at === null) return null;
  return {
    setId: last.id, at: last.logged_at, seconds: await ownRest(store, last.exercise_id) ?? await settings(store).get('restSeconds'),
    workoutId: workout.id, exerciseId: last.exercise_id, machineId: last.machine_id,
  };
}

type Time = Pick<Rest, 'at' | 'seconds'>;

/** Whole seconds of rest left, 0 when it is over. */
export function restLeft({ at, seconds }: Time, now: number): number {
  if (now < at - CORRECTION_MS) return 0;
  return Math.min(seconds, Math.max(0, Math.ceil(seconds - (now - at) / 1000)));
}

export function isJustOver({ at, seconds }: Time, now: number): boolean {
  const late = now - at - seconds * 1000;
  return late >= 0 && late < LATE_MS;
}
