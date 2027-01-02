// How large a workout usually is, and what was done of it, in one quiet line.
import { isHome } from '../core/home';
import { usualSize } from '../core/usual';
import type { PastSize } from '../core/usual';
import type { Candidate } from '../core/next';
import type { LatelyDone } from '../data/past';

/** Null when it is not known. They come newest first, and the workouts in progress do not count. */
export function usualOf(lately: LatelyDone[], exercises: Map<string, Candidate>, { gymId, focus }: Pick<LatelyDone, 'gymId' | 'focus'>): number | null {
  const workouts = new Map<string, PastSize>();
  for (const { workoutId, gymId: where, focus: chosen, isOver, exerciseId, sets } of lately) {
    if (!isOver) continue;
    const workout = workouts.get(workoutId) ?? { exercises: [], focus: chosen, isHome: isHome(where) };
    workout.exercises.push({ id: exerciseId, primary: exercises.get(exerciseId)?.primary ?? [], sets });
    workouts.set(workoutId, workout);
  }
  return usualSize([...workouts.values()], { focus, isHome: isHome(gymId) });
}

/** Only says how it usually is, never that something is missing or too much. */
export function paceText(done: number, usual: number | null): string | null {
  if (usual === null) return null;
  if (done >= usual) return 'That’s your usual workout';
  return done === 0 ? `You usually do ${usual} ${usual === 1 ? 'exercise' : 'exercises'}` : `${done} done, you usually do ${usual}`;
}
