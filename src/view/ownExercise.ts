// Changing and deleting an exercise that the owner added. Those of the library stay as they are.
import type { Kind, Muscle } from '../core/types';
import type { Store } from '../data/store';
import { plain } from './names';
import { Refused } from './refused';

interface Own { id: string; name: string; kind: Kind; custom: number }

export function changeExercise(store: Store, id: string, { name, muscles }: { name?: string; muscles?: Muscle[] }): Promise<void> {
  const wanted = name?.trim();
  return store.transaction(async (inside) => {
    const exercises = await inside.list<Own>('exercises');
    const own = exercises.find((one) => one.id === id && one.custom === 1);
    if (!own) throw new Error('This exercise cannot be changed');
    if (wanted === '') throw new Refused('An exercise needs a name');
    if (muscles?.length === 0) throw new Refused('An exercise needs a main muscle');
    if (wanted !== undefined && exercises.some((one) => one.id !== id && one.kind === own.kind && plain(one.name) === plain(wanted))) {
      throw new Refused(`You already have an exercise called ${wanted}`);
    }
    await inside.put('exercises', {
      id, ...(wanted !== undefined && { name: wanted }), ...(muscles && { primary_muscles: JSON.stringify(muscles) }),
    });
  });
}

/** Its sets and machines stay, out of sight. */
export function deleteExercise(store: Store, id: string): Promise<void> {
  return store.transaction(async (inside) => {
    const exercise = await inside.get<Own>('exercises', id);
    if (exercise?.custom === 0) throw new Error('An exercise of the library cannot be deleted');
    if (exercise) await inside.remove('exercises', id);
  });
}

export async function bringBackExercise(store: Store, id: string): Promise<void> {
  await store.put('exercises', { id });
}
