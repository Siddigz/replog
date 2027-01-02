// How large a workout usually is, and what was done of it, in one quiet line.
import { isHome } from '../core/home';
import { usualSize } from '../core/usual';
import type { PastSize, UsualSize } from '../core/usual';
import type { Candidate } from '../core/next';
import type { LatelyDone } from '../data/past';
import { DAYS } from './names';

/** For the workout `workoutId`, or null when it is not known. They come newest first, and others in progress do not count. */
export function usualOf(
  lately: LatelyDone[], exercises: Map<string, Candidate>, { workoutId: current, gymId, focus }: Pick<LatelyDone, 'workoutId' | 'gymId' | 'focus'>,
): UsualSize | null {
  const workouts = new Map<string, PastSize>();
  const today: PastSize['exercises'] = [];
  for (const { workoutId, gymId: where, focus: chosen, isOver, exerciseId, sets } of lately) {
    const done = { id: exerciseId, primary: exercises.get(exerciseId)?.primary ?? [], sets };
    if (workoutId === current) today.push(done);
    else if (isOver) {
      const workout = workouts.get(workoutId) ?? { exercises: [], focus: chosen, isHome: isHome(where) };
      workout.exercises.push(done);
      workouts.set(workoutId, workout);
    }
  }
  return usualSize([...workouts.values()], { focus, isHome: isHome(gymId), today });
}

/** Only says how it usually is, never that something is missing or too much. */
export function paceText(done: number, usual: UsualSize | null): string | null {
  if (usual === null) return null;
  const { size, kind } = usual;
  if (kind === null) {
    if (done >= size) return 'That’s your usual workout';
    return done === 0 ? `You usually do ${size} ${size === 1 ? 'exercise' : 'exercises'}` : `${done} done, you usually do ${size}`;
  }
  const day = DAYS[kind].toLowerCase();
  if (done >= size) return `That’s your usual ${day}`;
  // Shorter, or it would not fit on one line.
  return done === 0 ? `You usually do ${size} on ${day}s` : `${done} done, usually ${size} on ${day}s`;
}
