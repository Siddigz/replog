import { HOME, gymName, isHome } from '../core/home';
import type { Store } from '../data/store';
import { plain } from './names';
import { closeStaleWorkouts, stillOpen } from './openWorkout';
import { Refused } from './refused';
import { settings } from './settings';

export interface Gym { id: string; name: string }

// The ids of the gyms in the order they were made, as JSON. The rows themselves come back from a file in another order.
const ORDER = 'gym-order';

async function readOrder(store: Store): Promise<string[]> {
  const row = await store.get<{ value: string | null }>('settings', ORDER);
  const order: unknown = JSON.parse(row?.value ?? '[]');
  return Array.isArray(order) ? order : [];
}

/** In the order they were made, with Home as the last one, once it was chosen. */
export async function listGyms(store: Store): Promise<Gym[]> {
  const order = new Map((await readOrder(store)).map((id, i) => [id, i]));
  const place = ({ id }: Gym) => order.get(id) ?? order.size;
  const all = (await store.list<Gym>('gyms')).map((gym) => ({ id: gym.id, name: gymName(gym) })).sort((a, b) => place(a) - place(b));
  return [...withoutHome(all), ...all.filter(({ id }) => isHome(id))];
}

export const withoutHome = (gyms: Gym[]): Gym[] => gyms.filter(({ id }) => !isHome(id));

/** The gyms and Home, also before that was ever chosen. Nothing without any of them. */
export const placesFor = (gyms: Gym[]): Gym[] => (gyms.length === 0 ? [] : [...withoutHome(gyms), HOME]);

const GYM_WORDS = {
  notHere: 'Not at this gym',
  /** The title of its page, instead of its name. */
  title: null as string | null,
  hint: 'Tick what’s here. Free weights are already on.',
  settings: 'Settings of this gym',
  showAll: 'Show what other gyms have',
};
const HOME_WORDS: typeof GYM_WORDS = {
  notHere: 'Not at home',
  title: 'What you do at home',
  hint: 'Only what you tick or log is suggested.',
  settings: 'Settings of Home',
  showAll: 'Show all exercises',
};

/** What reads differently at Home. */
export const wordsAt = (gymId: string | null) => (isHome(gymId) ? HOME_WORDS : GYM_WORDS);

/** The gym used last, or the first one when that is gone. Home only when it was used last. */
export async function currentGym(store: Store, gyms: Gym[]): Promise<string | null> {
  const last = await settings(store).get('gymId');
  return (gyms.find(({ id }) => id === last) ?? withoutHome(gyms)[0])?.id ?? null;
}

/** Where the owner is: at the gym of the workout in progress, which can be none, or else at the one that is chosen. */
export async function placeOf(store: Store, gyms: Gym[]): Promise<string | null> {
  const open = await store.openWorkout();
  return open ? open.gym_id : currentGym(store, gyms);
}

/** Says where to set the gym when the owner is at none. */
export const noGymText = (hasGyms: boolean, why: string): string => `${hasGyms ? 'Choose' : 'Add'} your gym on the first screen to ${why}.`;

/** A workout that went along to another place, and which place was chosen before. */
export interface Moved { workoutId: string; from: string | null; to: string; chosen: string | null }

/** Notes which gym is chosen, and whether the owner did that or a location. */
export async function setGym(store: Store, gymId: string | null, by: 'hand' | 'location'): Promise<void> {
  await settings(store).set('gymId', gymId);
  await settings(store).set('gymByHand', by === 'hand');
}

/** Sets where the owner is, and makes Home the first time. A workout in progress moves along whole: it was started with the wrong gym, or without one. Gives what moved, for an Undo. */
export function chooseGym(store: Store, gymId: string, now: number): Promise<Moved | null> {
  return store.transaction(async (inside) => {
    if (isHome(gymId) && !await inside.get('gyms', gymId)) await inside.put('gyms', HOME);
    const chosen = await settings(inside).get('gymId');
    await setGym(inside, gymId, 'hand');
    // One left open hours ago was at the gym it says.
    await closeStaleWorkouts(inside, now);
    const open = await inside.openWorkout();
    if (!open || open.gym_id === gymId) return null;
    await inside.moveWorkout(open.id, gymId);
    return { workoutId: open.id, from: open.gym_id, to: gymId, chosen };
  });
}

/**
 * Nothing when the workout is over or somewhere else by now. A set logged meanwhile comes along, and its machine is then listed
 * at both gyms: a workout with a set on a machine that its gym does not have would lose the plan for the next set.
 */
export function undoMove(store: Store, { workoutId, from, to, chosen }: Moved, now: number): Promise<void> {
  return store.transaction(async (inside) => {
    if ((await stillOpen(inside, workoutId, now))?.gym_id !== to) return;
    await setGym(inside, chosen, 'hand');
    await inside.moveWorkout(workoutId, from);
  });
}

/** Adds a gym and chooses it. A name that is already there chooses that gym. */
export function addGym(store: Store, name: string, now: number): Promise<string> {
  const wanted = name.trim();
  return store.transaction(async (inside) => {
    if (!wanted) throw new Error('A gym needs a name');
    const gyms = withoutHome(await listGyms(inside));
    const same = gyms.find((gym) => gym.name.toLowerCase() === wanted.toLowerCase());
    const id = same?.id ?? await inside.put('gyms', { name: wanted });
    if (!same) {
      // With those that are not in it yet, and the deleted ones, which can come back.
      const order = [...new Set([...await readOrder(inside), ...gyms.map((gym) => gym.id), id])];
      await inside.put('settings', { id: ORDER, value: JSON.stringify(order) });
    }
    await chooseGym(inside, id, now);
    return id;
  });
}

export function renameGym(store: Store, id: string, name: string): Promise<void> {
  const wanted = name.trim();
  return store.transaction(async (inside) => {
    if (!wanted) throw new Refused('A gym needs a name');
    const gyms = await listGyms(inside);
    if (isHome(id)) throw new Refused('Home keeps its name');
    if (!gyms.some((gym) => gym.id === id)) throw new Error('This gym was deleted');
    if (withoutHome(gyms).some((gym) => gym.id !== id && plain(gym.name) === plain(wanted))) {
      throw new Refused(`You already have a gym called ${wanted}`);
    }
    await inside.put('gyms', { id, name: wanted });
  });
}

/** Its workouts and machines keep pointing at it, so that all is as before when it comes back. */
export function deleteGym(store: Store, id: string, now: number): Promise<void> {
  return store.transaction(async (inside) => {
    if (isHome(id)) throw new Refused('Home cannot be deleted');
    await closeStaleWorkouts(inside, now);
    if ((await inside.openWorkouts()).some((workout) => workout.gym_id === id)) {
      throw new Refused('A workout is going on there. End it or move it to another gym first');
    }
    await inside.remove('gyms', id);
  });
}

export async function bringBackGym(store: Store, id: string): Promise<void> {
  await store.put('gyms', { id });
}
