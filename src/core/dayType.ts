// What kind of day a workout was, from what was done in it.
import parts from '../library/parts.json';
import { AREAS, FOCUS_AREAS } from './next';
import type { Area, Focus } from './next';
import type { Muscle } from './types';

const LEAST_EXERCISES = 3;
const MOST_OF_SETS = 0.8;                 // of one kind, to be named after it
const LEAST_EACH = 2;                     // exercises of push and of pull, for an upper body day
const FULL_MOST = 0.6;                    // of the sets for push, pull or legs, for a full body day
const DEADLIFT = 'Barbell_Deadlift';
/** Often done on a pull day, though their main muscles are of another kind. */
const ALSO_PULL = new Set([...parts['rear shoulders'], DEADLIFT]);

/** An exercise with its main muscles and how many sets were done. */
export interface DoneSets { id: string; primary: readonly Muscle[]; sets: number }

/** Null when it is not clear. An exercise is for what more than half of its main muscles are in. */
export function dayType(exercises: DoneSets[]): Focus | null {
  if (exercises.length < LEAST_EXERCISES) return null;
  const all = exercises.reduce((sum, { sets }) => sum + sets, 0);
  const of = (areas: readonly Area[], also: (id: string) => boolean = () => false): { count: number; share: number } => {
    const muscles = new Set<Muscle>(areas.flatMap((area) => AREAS[area].muscles));
    const own = exercises.filter(({ id, primary }) =>
      also(id) || primary.filter((muscle) => muscles.has(muscle)).length > primary.length / 2);
    return { count: own.length, share: own.reduce((sum, { sets }) => sum + sets, 0) / all };
  };

  // Arms first: many curls and a few pushdowns would also be a pull day.
  if (of(FOCUS_AREAS.arms).share >= MOST_OF_SETS && of(['biceps']).count > 0 && of(['triceps']).count > 0) return 'arms';
  const clear = (['push', 'legs', 'core'] as const).find((focus) => of(FOCUS_AREAS[focus]).share >= MOST_OF_SETS);
  if (clear) return clear;
  if (of([...FOCUS_AREAS.pull, 'lower back'], (id) => ALSO_PULL.has(id)).share >= MOST_OF_SETS) {
    // With only those that also count, it is not clear, and not a full body day either.
    return of(FOCUS_AREAS.pull).count > 0 ? 'pull' : null;
  }

  // A few sets of calves or thighs do not make it a day for the legs.
  const hasLegs = exercises.some(({ primary }) => primary.some((muscle) => AREAS.legs.muscles.includes(muscle)));
  if (!hasLegs) {
    const enough = [FOCUS_AREAS.push, FOCUS_AREAS.pull].every((areas) => of(areas).count >= LEAST_EACH);
    return enough && of(FOCUS_AREAS.upper).share >= MOST_OF_SETS ? 'upper' : null;
  }
  const kinds = [of(FOCUS_AREAS.push), of(FOCUS_AREAS.pull, (id) => id === DEADLIFT), of(['legs'])];
  return kinds.every(({ count, share }) => count > 0 && share <= FULL_MOST) ? 'full' : null;
}
