import { daysBetween } from './dates';
import { byName } from './names';
import type { LocalDate, Muscle } from './types';

export interface Candidate { id: string; name: string; primary: Muscle[]; secondary: Muscle[]; common: number } // lower = more common
export interface DoneExercise { exerciseId: string; date: LocalDate; sets: number }
export interface NextPick { exerciseId: string; muscle: Muscle; daysAgo: number | null }
export interface NextInput {
  available: Candidate[];                                                // what this gym has
  all: Candidate[];
  done: DoneExercise[];
  today: LocalDate;
  focus?: Focus | null;                                                  // what the workout is for, if chosen
}
export type Focus = 'push' | 'pull' | 'legs' | 'upper' | 'arms' | 'core' | 'full';

/** Always considered, and listed in the order that settles ties. */
export const MAIN_MUSCLES: readonly Muscle[] = ['chest', 'lats', 'quadriceps', 'shoulders', 'hamstrings',
  'middle back', 'triceps', 'biceps', 'glutes', 'calves', 'abdominals'];

const PUSH: readonly Muscle[] = ['chest', 'shoulders', 'triceps'];
const PULL: readonly Muscle[] = ['lats', 'middle back', 'biceps', 'traps', 'forearms'];

export const FOCUS_MUSCLES: Record<Focus, readonly Muscle[]> = {
  push: PUSH,
  pull: PULL,
  legs: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'abductors', 'adductors'],
  upper: [...PUSH, ...PULL],
  arms: ['biceps', 'triceps', 'forearms'],
  core: ['abdominals', 'lower back'],
  full: MAIN_MUSCLES,
};

const MAX_PICKS = 3;
const MAX_REST_DAYS = 14;                 // longer rest does not raise a muscle's score
const RECENT_DAYS = 7;                    // today included
const SECONDARY_SHARE = 0.5;
const MAX_RECENT_SETS = 4;                // more do not lower the score, so that rest counts most

interface Trained { daysAgo: number | null; recentSets: number }

/** Travelling west can leave a workout dated after today, which counts as today. */
function upToToday(done: DoneExercise[], today: LocalDate): DoneExercise[] {
  return done.map((entry) => (entry.date > today ? { ...entry, date: today } : entry));
}

/** When each muscle was last a primary muscle, and its sets in the recent days. */
export function trainedMuscles(
  all: Candidate[], history: DoneExercise[], today: LocalDate,
): Map<Muscle, Trained> {
  const done = upToToday(history, today);
  const byId = new Map(all.map((exercise) => [exercise.id, exercise]));
  const trained = new Map<Muscle, Trained>();
  const entry = (muscle: Muscle): Trained => {
    const found = trained.get(muscle) ?? { daysAgo: null, recentSets: 0 };
    trained.set(muscle, found);
    return found;
  };

  for (const { exerciseId, date, sets } of done) {
    const exercise = byId.get(exerciseId);
    if (!exercise) continue;
    const daysAgo = daysBetween(date, today);
    const recentSets = daysAgo < RECENT_DAYS ? sets : 0;
    for (const muscle of exercise.primary) {
      const found = entry(muscle);
      found.daysAgo = Math.min(daysAgo, found.daysAgo ?? daysAgo);
      found.recentSets += recentSets;
    }
    for (const muscle of exercise.secondary) {
      if (!exercise.primary.includes(muscle)) entry(muscle).recentSets += recentSets * SECONDARY_SHARE;
    }
  }
  return trained;
}

/** How many different days each exercise was done on. */
function dayCounts(done: DoneExercise[]): Map<string, number> {
  const dates = new Map<string, Set<LocalDate>>();
  for (const { exerciseId, date } of done) {
    dates.set(exerciseId, (dates.get(exerciseId) ?? new Set()).add(date));
  }
  return new Map([...dates].map(([id, days]) => [id, days.size]));
}

/**
 * Up to three exercises to do next, for the muscles most in need of one. With a focus only its muscles
 * count, and they take turns again until there are three. Those that are not a main muscle and were never
 * trained come after all others, or they would always seem the longest rested.
 */
export function suggestNext({ available, all, done: history, today, focus }: NextInput): NextPick[] {
  const done = upToToday(history, today);
  const trained = trainedMuscles(all, done, today);
  const score = (muscle: Muscle): number => {
    const found = trained.get(muscle);
    return Math.min(found?.daysAgo ?? MAX_REST_DAYS, MAX_REST_DAYS)
      - Math.min(found?.recentSets ?? 0, MAX_RECENT_SETS);
  };

  // Other muscles count only once trained as a primary muscle.
  const others = [...trained]
    .filter(([muscle, { daysAgo }]) => daysAgo !== null && !MAIN_MUSCLES.includes(muscle))
    .map(([muscle]) => muscle)
    .sort();
  // The sort is stable, so tied muscles stay in this order.
  const muscles = [...(focus ? FOCUS_MUSCLES[focus] : [...MAIN_MUSCLES, ...others])]
    .sort((a, b) => score(b) - score(a));

  const days = dayCounts(done);
  const preferred = [...available].sort((a, b) =>
    (days.get(b.id) ?? 0) - (days.get(a.id) ?? 0)
    || a.common - b.common
    || byName(a.name, b.name));

  // Exercises done today or already picked.
  const used = new Set(done.filter((entry) => entry.date === today).map((entry) => entry.exerciseId));
  const picks: NextPick[] = [];
  const pickFrom = (turns: Muscle[]): void => {
    let added: number;
    do {
      added = 0;
      for (const muscle of turns) {
        if (picks.length === MAX_PICKS) break;
        const exercise = preferred.find((c) => !used.has(c.id) && c.primary.includes(muscle));
        if (!exercise) continue;
        used.add(exercise.id);
        picks.push({ exerciseId: exercise.id, muscle, daysAgo: trained.get(muscle)?.daysAgo ?? null });
        added++;
      }
    } while (focus && added > 0 && picks.length < MAX_PICKS);
  };

  // A core day has only one main muscle, so its other one takes turns with it from the start.
  const comesLast = (muscle: Muscle): boolean => focus !== 'core' && !MAIN_MUSCLES.includes(muscle)
    && (trained.get(muscle)?.daysAgo ?? null) === null;
  pickFrom(muscles.filter((muscle) => !comesLast(muscle)));
  pickFrom(muscles.filter(comesLast));
  return picks;
}

/** The exercises that train a muscle mainly, and those that train it a little. */
export function exercisesFor(muscle: Muscle, list: Candidate[]): { main: Candidate[]; little: Candidate[] } {
  return {
    main: list.filter((c) => c.primary.includes(muscle)),
    little: list.filter((c) => !c.primary.includes(muscle) && c.secondary.includes(muscle)),
  };
}
