// Whether a muscle had plenty or little this week, against what is usual for the owner. Nothing here is a goal.
import { daysBetween } from './dates';
import type { Candidate } from './next';
import type { LocalDate, Muscle } from './types';

/** How many sets of an exercise were done on a day. A day can have more than one of these. */
export interface SetsDone { exerciseId: string; date: LocalDate; sets: number }

export type WeekAmount = 'little' | 'usual' | 'plenty';

const WEEK = 7;
const WEEKS = 8;                          // before this one, that say what is usual
const LEAST_WEEKS = 3;                    // with a workout, or nothing is said
const PLENTY = 1.25;                      // of the usual sets
const LITTLE = 0.5;
const SECONDARY = 0.5;                    // what a set counts for a muscle that it trains a little

export function median(numbers: number[]): number {
  const sorted = [...numbers].sort((a, b) => a - b);
  const half = sorted.length / 2;
  return (sorted[Math.ceil(half) - 1] + sorted[Math.floor(half)]) / 2;
}

/**
 * For each area, by its muscles. The weeks are the last 7 days with today, and those before that. Before the workout of today such a
 * week has one day less of training in it, and a muscle trained twice a week would always seem to have had little. So for little the
 * same weekday a week ago counts as well. Everything is usual with few weeks to go by, and after a week without a workout.
 */
export function weekOf<A>(areas: ReadonlyMap<A, readonly Muscle[]>, all: Candidate[], done: SetsDone[], today: LocalDate): Map<A, WeekAmount> {
  const exercises = new Map(all.map((exercise) => [exercise.id, exercise]));
  // Travelling west can leave a workout dated after today, which counts as today.
  const lately = done.map(({ exerciseId, date, sets }) => ({ exerciseId, sets, ago: Math.max(0, daysBetween(date, today)) }))
    .filter(({ ago }) => ago < (WEEKS + 1) * WEEK);
  const weekNo = (ago: number): number => Math.floor(ago / WEEK);
  const before = [...new Set(lately.map(({ ago }) => weekNo(ago)))].filter((week) => week > 0);
  const hasOne = (from: number): boolean => lately.some(({ ago }) => ago >= from && ago < from + WEEK);
  const isKnown = before.length >= LEAST_WEEKS && hasOne(1) && hasOne(1 + WEEK);

  return new Map([...areas].map(([area, muscles]) => {
    if (!isKnown) return [area, 'usual'];
    const weeks = Array<number>(WEEKS + 1).fill(0);
    let weekAgo = 0;
    for (const { exerciseId, sets, ago } of lately) {
      const exercise = exercises.get(exerciseId);
      const isIn = (own: Muscle[] = []): boolean => own.some((muscle) => muscles.includes(muscle));
      const counted = isIn(exercise?.primary) ? sets : isIn(exercise?.secondary) ? sets * SECONDARY : 0;
      weeks[weekNo(ago)] += counted;
      if (ago === WEEK) weekAgo += counted;
    }
    const usual = median(before.map((week) => weeks[week]));
    if (usual === 0) return [area, 'usual'];
    if (weeks[0] >= usual * PLENTY) return [area, 'plenty'];
    return [area, weeks[0] + weekAgo <= usual * LITTLE ? 'little' : 'usual'];
  }));
}
