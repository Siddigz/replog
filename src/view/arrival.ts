// Which gym the owner is at, from the location of the phone. The coordinates stay in the database, and never go into a
// message or an error.
import { isHome } from '../core/home';
import { isNewArrival, nearestGym } from '../core/visits';
import type { Place } from '../core/visits';
import type { Store } from '../data/store';
import { closeStaleWorkouts } from './openWorkout';
import { settings } from './settings';

export interface Reading extends Place {
  /** In metres, or null when the phone does not say. */
  accuracy: number | null;
  /** When the phone was there. */
  at: number;
}

const MINUTE = 60_000;
const OLD_MS = 2 * MINUTE;
const FOUND_M = 200;
/** Stricter, since every later arrival goes by it. */
const SAVED_M = 100;
const BEFORE_START = 180 * MINUTE;

const isGood = ({ accuracy, at }: Reading, limitM: number, now: number): boolean =>
  accuracy !== null && accuracy <= limitM && now - at <= OLD_MS;

interface GymRow { id: string; lat: number | null; lon: number | null }

/** The gyms, with where they are. Home has no place. */
async function places(store: Store): Promise<{ id: string; place: Place | null }[]> {
  return (await store.list<GymRow>('gyms'))
    .filter(({ id }) => !isHome(id))
    .map(({ id, lat, lon }) => ({ id, place: lat === null || lon === null ? null : { lat, lon } }));
}

/** Whether there is any gym to look for. */
export const hasPlaces = async (store: Store): Promise<boolean> => (await places(store)).some(({ place }) => place);

export const hasPlace = async (store: Store, gymId: string): Promise<boolean> =>
  (await places(store)).some(({ id, place }) => id === gymId && place);

const visits = (store: Store) => store.list<{ gym_id: string; arrived_at: number }>('visits');

/**
 * Notes being at a gym. A new arrival is saved and chooses the gym, unless the owner is at Home, chose a place since
 * `askedAt`, or has a workout in progress, which is never moved by a location. Gives whether it is new.
 */
async function noteArrival(store: Store, gymId: string, askedAt: number, now: number): Promise<boolean> {
  const last = (await visits(store))
    .filter(({ arrived_at: time }) => time <= now)
    .reduce<{ gymId: string; at: number } | null>((latest, { gym_id: id, arrived_at: time }) => (
      latest && latest.at > time ? latest : { gymId: id, at: time }), null);
  if (!isNewArrival(last, gymId, now)) return false;
  await store.put('visits', { gym_id: gymId, arrived_at: now });

  await closeStaleWorkouts(store, now);
  const chosenAt = (await store.get<{ updated_at: number }>('settings', 'gymId'))?.updated_at ?? 0;
  if (chosenAt < askedAt && !isHome(await settings(store).get('gymId')) && !await store.openWorkout()) {
    await settings(store).set('gymId', gymId);
  }
  return true;
}

/** Takes a reading that was asked for at `askedAt`. Null when it is not good enough, or at no gym. */
export function arrive(
  store: Store, reading: Reading, askedAt: number, now: number,
): Promise<{ gymId: string; isNew: boolean } | null> {
  return store.transaction(async (inside) => {
    if (!isGood(reading, FOUND_M, now)) return null;
    const gymId = nearestGym(reading, await places(inside));
    return gymId === null ? null : { gymId, isNew: await noteArrival(inside, gymId, askedAt, now) };
  });
}

/** Saves that a gym is where the owner is, which also counts as arriving there. False when the reading is not good enough. */
export function savePlace(store: Store, gymId: string, reading: Reading, askedAt: number, now: number): Promise<boolean> {
  return store.transaction(async (inside) => {
    if (isHome(gymId)) throw new Error('Home has no place');
    if (!await inside.get('gyms', gymId)) throw new Error('This gym was deleted');
    if (!isGood(reading, SAVED_M, now)) return false;
    await inside.put('gyms', { id: gymId, lat: reading.lat, lon: reading.lon });
    await noteArrival(inside, gymId, askedAt, now);
    return true;
  });
}

export function forgetPlace(store: Store, gymId: string): Promise<void> {
  return store.transaction(async (inside) => {
    if (await inside.get('gyms', gymId)) await inside.put('gyms', { id: gymId, lat: null, lon: null });
  });
}

/**
 * When the time at the gym began, for a workout: the arrival, if it was at that gym within 3 hours before Start, or else
 * Start. An arrival counts for the first workout after it only.
 */
export async function atGymSince(store: Store, workoutId: string, gymId: string | null, startedAt: number): Promise<number> {
  const arrivals = (await visits(store))
    .filter(({ gym_id: id, arrived_at: time }) => id === gymId && time <= startedAt && startedAt - time < BEFORE_START)
    .map(({ arrived_at: time }) => time);
  if (arrivals.length === 0) return startedAt;
  const arrivedAt = Math.max(...arrivals);
  const workouts = await store.list<{ id: string; started_at: number }>('workouts');
  const isUsed = workouts.some(({ id, started_at: time }) => id !== workoutId && time >= arrivedAt && time <= startedAt);
  return isUsed ? startedAt : arrivedAt;
}

/**
 * Gives what to call each time the app comes to the front. It looks at most once a minute. `look` gives whether there was
 * a reading. Without one the next call looks again, also a call that came meanwhile: a phone that is still locked
 * gives none. The gym can always be chosen by hand, so a failure is not shown.
 */
export function createLookout(look: () => Promise<boolean>, now: () => number): () => void {
  let isLooking = false;
  let isAsked = false;
  let next = -Infinity;
  const check = async (): Promise<void> => {
    if (isLooking) {
      isAsked = true;
      return;
    }
    if (now() < next) return;
    isLooking = true;
    isAsked = false;
    if (await look().catch(() => false)) next = now() + MINUTE;
    isLooking = false;
    if (isAsked) await check();
  };
  return () => { void check(); };
}
