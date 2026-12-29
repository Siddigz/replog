import type { Store } from '../data/store';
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

/** Sets where the owner is. A workout in progress moves along, since it can have been started with another gym chosen. */
export function chooseGym(store: Store, gymId: string): Promise<void> {
  return store.transaction(async (inside) => {
    await settings(inside).set('gymId', gymId);
    const open = await inside.openWorkout();
    if (open && open.gym_id !== gymId) await inside.put('workouts', { id: open.id, gym_id: gymId });
  });
}

/** Adds a gym and chooses it. A name that is already there chooses that gym. */
export function addGym(store: Store, name: string): Promise<string> {
  const wanted = name.trim();
  return store.transaction(async (inside) => {
    if (!wanted) throw new Error('A gym needs a name');
    const same = (await listGyms(inside)).find((gym) => gym.name.toLowerCase() === wanted.toLowerCase());
    const id = same?.id ?? await inside.put('gyms', { name: wanted });
    await chooseGym(inside, id);
    return id;
  });
}
