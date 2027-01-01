// Renaming any exercise, and changing the muscles of one that the owner added, or deleting it.
import { repLogName } from '../core/names';
import type { Kind, Muscle } from '../core/types';
import type { Store } from '../data/store';
import { saveExerciseSettings } from './exerciseSettings';
import type { SettingsOf } from './exerciseSettings';
import { cleanName, plain } from './names';
import { Refused } from './refused';

interface Own { id: string; name: string; kind: Kind; custom: number }

/** Emptying the name of one that came with RepLog brings back the name it has there. */
export function changeExercise(store: Store, id: string, { name, muscles }: { name?: string; muscles?: Muscle[] }): Promise<void> {
  return store.transaction(async (inside) => {
    const exercises = await inside.list<Own>('exercises');
    const exercise = exercises.find((one) => one.id === id);
    if (!exercise) throw new Error('This exercise was deleted');
    if (muscles && exercise.custom === 0) throw new Error('An exercise of the library keeps its muscles');
    const wanted = name === undefined ? undefined : cleanName(name) || (repLogName(id) ?? '');
    if (wanted === '') throw new Refused('An exercise needs a name');
    if (muscles?.length === 0) throw new Refused('An exercise needs a main muscle');
    // Saved without a change, one of the library still gets its corrections.
    if (wanted === exercise.name && !muscles) return;
    if (wanted !== undefined && wanted !== exercise.name && exercises.some((one) => one.id !== id && one.kind === exercise.kind && plain(one.name) === plain(wanted))) {
      throw new Refused(`You already have an exercise called ${wanted}`);
    }
    await inside.put('exercises', {
      id, ...(wanted !== undefined && { name: wanted }), ...(muscles && { primary_muscles: JSON.stringify(muscles) }),
    });
  });
}

/**
 * Saves the name and muscles of an exercise and the name on its machine, all of them or none. Gives the machine, which its
 * name adds when it was not there yet. A machine keeps its name when that is emptied.
 */
export function saveNames(
  store: Store, of: SettingsOf, { machineName = '', ...exercise }: { name?: string; muscles?: Muscle[]; machineName?: string },
): Promise<string | null> {
  return store.transaction(async (inside) => {
    await changeExercise(inside, of.exerciseId, exercise);
    if (!machineName.trim()) return of.machineId;
    return (await saveExerciseSettings(inside, of, { name: machineName })).machineId;
  });
}

/** What RepLog calls the exercise, when that is not what is typed. Null for one that the owner added. */
export function nameToOffer(id: string, typed: string): string | null {
  const original = repLogName(id);
  return cleanName(typed) === original ? null : original;
}

export interface Names { name: string; muscles: Muscle[]; machineName: string }

/** What an exercise is called when its name is emptied: what RepLog calls it, or else what it was called. */
export const greyName = (id: string, was: string): string => repLogName(id) ?? cleanName(was);

/** What to give `saveNames`, or null when nothing was changed. A machine that is emptied keeps its name, and so do the muscles. */
export function namesToSave(id: string, start: Names, typed: Names): Partial<Names> | null {
  const name = cleanName(typed.name) || greyName(id, start.name);
  const machineName = cleanName(typed.machineName);
  const changes = {
    ...(name !== cleanName(start.name) && { name }),
    ...(machineName && machineName !== cleanName(start.machineName) && { machineName }),
    ...(typed.muscles.length > 0 && typed.muscles.join() !== start.muscles.join() && { muscles: typed.muscles }),
  };
  return Object.keys(changes).length > 0 ? changes : null;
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
