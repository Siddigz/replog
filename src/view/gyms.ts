import type { Store } from '../data/store';
import { plain } from './names';
import { closeStaleWorkouts } from './openWorkout';
import { Refused } from './refused';
import { settings } from './settings';

export interface Gym { id: string; name: string }

export async function listGyms(store: Store): Promise<Gym[]> {
  return (await store.list<Gym>('gyms')).map(({ id, name }) => ({ id, name }));
}

/** The gym used last, or the first one when that is gone. */
export async function currentGym(store: Store, gyms: Gym[]): Promise<string | null> {
  const last = await settings(store).get('gymId');
  return (gyms.find(({ id }) => id === last) ?? gyms[0])?.id ?? null;
}

/** Sets where the owner is. A workout in progress moves along whole: it was started with the wrong gym, or without one. */
export function chooseGym(store: Store, gymId: string, now: number): Promise<void> {
  return store.transaction(async (inside) => {
    await settings(inside).set('gymId', gymId);
    // One left open hours ago was at the gym it says.
    await closeStaleWorkouts(inside, now);
    const open = await inside.openWorkout();
    if (open) await inside.moveWorkout(open.id, gymId);
  });
}

/** Adds a gym and chooses it. A name that is already there chooses that gym. */
export function addGym(store: Store, name: string, now: number): Promise<string> {
  const wanted = name.trim();
  return store.transaction(async (inside) => {
    if (!wanted) throw new Error('A gym needs a name');
    const same = (await listGyms(inside)).find((gym) => gym.name.toLowerCase() === wanted.toLowerCase());
    const id = same?.id ?? await inside.put('gyms', { name: wanted });
    await chooseGym(inside, id, now);
    return id;
  });
}

export function renameGym(store: Store, id: string, name: string): Promise<void> {
  const wanted = name.trim();
  return store.transaction(async (inside) => {
    if (!wanted) throw new Refused('A gym needs a name');
    const gyms = await listGyms(inside);
    if (!gyms.some((gym) => gym.id === id)) throw new Error('This gym was deleted');
    if (gyms.some((gym) => gym.id !== id && plain(gym.name) === plain(wanted))) {
      throw new Refused(`You already have a gym called ${wanted}`);
    }
    await inside.put('gyms', { id, name: wanted });
  });
}

/** Its workouts and machines keep pointing at it, so that all is as before when it comes back. */
export const deleteGym = (store: Store, id: string): Promise<void> => store.remove('gyms', id);

export async function bringBackGym(store: Store, id: string): Promise<void> {
  await store.put('gyms', { id });
}
