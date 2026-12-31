// Which gym the owner is at, from the location of the phone. The coordinates stay in the database, and never go into a
// message or an error.
import { isHome } from '../core/home';
import { GYM_RADIUS_M, distanceM, isNewArrival, nearestGym } from '../core/visits';
import type { Place } from '../core/visits';
import type { Db } from '../data/db';
import type { Store } from '../data/store';
import { setGym } from './gyms';
import type { Moved } from './gyms';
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

/** How long before Start a place chosen by hand is for that workout. */
const BY_HAND_MS = 5 * MINUTE;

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

/**
 * Notes being at a gym since `askedAt`, when the location was asked for. A new arrival is saved. It chooses the gym, also
 * instead of Home, unless the owner chose a place by hand since. Start does not wait for the location, so a workout
 * without a set goes along, unless its place was chosen by hand. One with a set is never moved by a location: then the gym
 * is chosen by the first reading there after the workout. Gives whether the arrival is new, and what moved.
 */
async function noteArrival(store: Store, gymId: string, askedAt: number, now: number): Promise<{ isNew: boolean; moved?: Moved }> {
  const last = (await store.list<{ gym_id: string; arrived_at: number }>('visits'))
    .filter(({ arrived_at: time }) => time <= now)
    .reduce<{ gymId: string; at: number } | null>((latest, { gym_id: id, arrived_at: time }) => (
      latest && latest.at > time ? latest : { gymId: id, at: time }), null);
  const isNew = isNewArrival(last, gymId, now);
  if (isNew) await store.put('visits', { gym_id: gymId, arrived_at: askedAt });

  await closeStaleWorkouts(store, now);
  const arrivedAt = isNew || !last ? askedAt : last.at;
  const chosenAt = (await store.get<{ updated_at: number }>('settings', 'gymId'))?.updated_at ?? 0;
  if (chosenAt >= arrivedAt) return { isNew };
  const open = await store.openWorkout();
  let moved: Moved | undefined;
  if (open) {
    const isByHand = await settings(store).get('gymByHand') && chosenAt >= open.started_at - BY_HAND_MS;
    if (open.last_set_at !== null || isByHand) return { isNew };
    if (open.gym_id !== gymId) {
      moved = { workoutId: open.id, from: open.gym_id, to: gymId, chosen: await settings(store).get('gymId') };
      await store.moveWorkout(open.id, gymId);
    }
  }
  await setGym(store, gymId, 'location');
  return { isNew, moved };
}

/** Takes a reading that was asked for at `askedAt`. Null when it is not good enough. */
export function arrive(
  store: Store, reading: Reading, askedAt: number, now: number,
): Promise<{ gymId: string | null; isNew: boolean; moved?: Moved } | null> {
  return store.transaction(async (inside) => {
    if (!isGood(reading, FOUND_M, now)) return null;
    const gymId = nearestGym(reading, await places(inside));
    return { gymId, ...(gymId === null ? { isNew: false } : await noteArrival(inside, gymId, askedAt, now)) };
  });
}

/** Saves that a gym is where the owner is, which also counts as arriving there. Null when the reading is not good enough. */
export function savePlace(
  store: Store, gymId: string, reading: Reading, askedAt: number, now: number,
): Promise<{ moved?: Moved } | null> {
  return store.transaction(async (inside) => {
    if (isHome(gymId)) throw new Error('Home has no place');
    if (!await inside.get('gyms', gymId)) throw new Error('This gym was deleted');
    if (!isGood(reading, SAVED_M, now)) return null;
    await inside.put('gyms', { id: gymId, lat: reading.lat, lon: reading.lon });
    const { moved } = await noteArrival(inside, gymId, askedAt, now);
    // It is the owner who said so.
    if (await settings(inside).get('gymId') === gymId) await setGym(inside, gymId, 'hand');
    return { moved };
  });
}

export function forgetPlace(store: Store, gymId: string): Promise<void> {
  return store.transaction(async (inside) => {
    if (await inside.get('gyms', gymId)) await inside.put('gyms', { id: gymId, lat: null, lon: null });
  });
}

/** How long before Start the owner can have come to a gym that is not saved. */
const NEW_PLACE_MS = 5 * MINUTE;

/** A place that is none of the gyms, how wrong it can be in metres, and when the location was asked for that was there. */
export interface Unknown { at: number; place: Place; accuracy: number }

/**
 * Keeps the last check that was at none of the gyms for sure, also if the reading is as wrong as it can be. One without a
 * good reading forgets it. While a workout goes on, a later one says nothing about where it was started, unless it is at a
 * gym.
 */
export async function noteUnknown(
  { store, db }: { store: Store; db: Db }, last: Unknown | null, reading: Reading | null, askedAt: number, now: number,
): Promise<Unknown | null> {
  const gyms = await places(store);
  const good = reading && isGood(reading, FOUND_M, now) ? reading : null;
  if (good && nearestGym(good, gyms) !== null) return null;
  const open = await store.openWorkout();
  if (open && askedAt > open.started_at) return last;
  if (!good || nearestGym(good, gyms, GYM_RADIUS_M + good.accuracy!) !== null) return null;
  const place = { lat: good.lat, lon: good.lon };
  return (await noGyms(db)).some((one) => distanceM(one, place) <= GYM_RADIUS_M) ? null : { at: askedAt, place, accuracy: good.accuracy! };
}

// The places that the owner said are no gym, on this phone only.
const NO_GYMS = 'no_gyms';

async function noGyms(db: Db): Promise<Place[]> {
  const [row] = await db.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [NO_GYMS]);
  return row ? JSON.parse(row.value) as Place[] : [];
}

/** Does not ask about this place again. It can still be saved as where a gym is. */
export async function saveNoGym(db: Db, place: Place): Promise<void> {
  await db.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [NO_GYMS, JSON.stringify([...await noGyms(db), place])]);
}

/** Whether a workout was started at what can be a new gym, by what `noteUnknown` kept. Not once a gym was saved there since. */
export async function isNewPlace(store: Store, workoutId: string, unknown: Unknown | null): Promise<boolean> {
  const open = await store.openWorkout();
  if (unknown === null || open?.id !== workoutId || isHome(open.gym_id)) return false;
  if (unknown.at > open.started_at || unknown.at < open.started_at - NEW_PLACE_MS) return false;
  if (nearestGym(unknown.place, await places(store), GYM_RADIUS_M + unknown.accuracy) !== null) return false;
  // One whose place is not saved can be where the owner is.
  return open.gym_id === null || await hasPlace(store, open.gym_id);
}

/** Between two readings when the app is opened again and again. */
const NEXT_LOOK_MS = 3 * MINUTE;

/**
 * Gives what to call each time the app comes to the front. `look` gives whether the location was asked for, with or
 * without a good answer: the next calls then do nothing for a few minutes, unless they say `always`. The gym can always
 * be chosen by hand, so a failure is not shown.
 */
export function createLookout(look: () => Promise<boolean>, now: () => number): (always?: boolean) => void {
  let isLooking = false;
  let next = -Infinity;
  return (always = false) => {
    // The one on its way was asked for just now.
    if (isLooking || (!always && now() < next)) return;
    isLooking = true;
    const from = now();
    look().catch(() => true).then((hasAsked) => {
      if (hasAsked) next = from + NEXT_LOOK_MS;
      isLooking = false;
    });
  };
}
