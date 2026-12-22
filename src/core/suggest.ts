import { daysBetween } from './dates';
import type { LocalDate } from './types';
import { roundToStep } from './units';

export interface PastSet {
  weight: number; reps: number; suggestedReps: number | null;
  converted?: true;                                                      // entered in the other unit
}
export interface PastSession { date: LocalDate; sets: PastSet[] }         // sets in the order done
export interface SuggestInput {
  history: PastSession[];                                                // oldest first, one unit
  exerciseDates: LocalDate[];                                            // on any machine, oldest first
  today: LocalDate; repMin: number; repMax: number; step: number;
  minWeight?: number | null;                                             // the empty bar, for a barbell
}
export interface PlannedSet { weight: number; reps: number }
export interface Suggestion {
  sets: PlannedSet[];                                                    // empty with no history
  topIndex: number;                                                      // -1 with no history
  daysAway: number | null;                                               // the longest gap since last time
  mode: 'none' | 'progress' | 'repeat' | 'lighter' | 'comeback';
}

// A break longer than this repeats last time.
const SHORT_BREAK_DAYS = 14;
// A break longer than this makes the weights lighter and starts a comeback.
const LONG_BREAK_DAYS = 28;
const HOLD_STEP = 5;                      // seconds

/** The first of the heaviest sets. */
function topIndexOf(sets: PastSet[]): number {
  return sets.reduce((top, set, i) => (set.weight > sets[top].weight ? i : top), 0);
}

function topWeight(session: PastSession): number {
  return session.sets[topIndexOf(session.sets)].weight;
}

/** A converted weight can fall between steps, so it is rounded to one a machine or bar can be set to. */
function loadable(set: PastSet, step: number): PastSet {
  if (!set.converted || set.weight <= 0) return set;
  return { ...set, weight: Math.max(roundToStep(set.weight, step), step) };
}

/** The sessions as suggestions see them: only sets with reps, and only sessions with such sets. */
function counted(history: PastSession[], step: number): PastSession[] {
  return history
    .map(({ date, sets }) => ({ date, sets: sets.filter((set) => set.reps > 0).map((set) => loadable(set, step)) }))
    .filter((session) => session.sets.length > 0);
}

/** The most days without the exercise from one date to another, however short the rest of the gaps. */
function longestGap(from: LocalDate, to: LocalDate, exerciseDates: LocalDate[]): number {
  const dates = [from, ...exerciseDates.filter((date) => date > from && date < to), to];
  return dates.reduce((longest, date, i) => (i === 0 ? 0 : Math.max(longest, daysBetween(dates[i - 1], date))), 0);
}

function lighterFactor(daysAway: number): number {
  if (daysAway > 112) return 0.7;
  if (daysAway > 56) return 0.8;
  return 0.9;
}

export function suggestSets(input: SuggestInput): Suggestion {
  const { exerciseDates, today, repMin, repMax, step } = input;
  const last = counted(input.history, step).at(-1);
  if (!last) return { sets: [], topIndex: -1, daysAway: null, mode: 'none' };

  const daysAway = longestGap(last.date, today, exerciseDates);
  const topIndex = topIndexOf(last.sets);
  const top = last.sets[topIndex];
  const sets = last.sets.map(({ weight, reps }) => ({ weight, reps }));
  const result = (mode: Suggestion['mode']): Suggestion => ({ sets, topIndex, daysAway, mode });

  if (daysAway > LONG_BREAK_DAYS) {
    const factor = lighterFactor(daysAway);
    const minWeight = input.minWeight ?? 0;
    for (const set of sets) {
      const rounded = roundToStep(set.weight * factor, step);
      // A light weight can round to nothing; last time's weight is kept instead.
      if (rounded > 0) set.weight = Math.min(Math.max(rounded, minWeight), set.weight);
    }
    sets[topIndex].reps = Math.min(top.reps, repMax);
    return result('lighter');
  }

  if (daysAway > SHORT_BREAK_DAYS) return result('repeat');

  const target = comebackTarget(input);
  if (target !== null) {
    const aimed = Math.min(top.suggestedReps ?? repMin, repMax);
    sets[topIndex] = top.reps >= aimed
      ? { weight: Math.min(top.weight + step, target), reps: Math.min(top.reps, repMax) }
      : { weight: top.weight, reps: aimed };
    return result('comeback');
  }

  const beaten = top.suggestedReps !== null && top.reps >= top.suggestedReps + 2;
  if (top.weight !== 0 && (top.reps >= repMax || beaten)) {
    sets[topIndex] = { weight: top.weight + step, reps: Math.min(repMin, top.reps) };
  } else {
    sets[topIndex].reps = top.reps + 1;
  }
  return result('progress');
}

/** The top weight from before a long break that has not been reached again, if any. */
export function comebackTarget(
  { history, exerciseDates, step }: Pick<SuggestInput, 'history' | 'exerciseDates' | 'step'>,
): number | null {
  let target: number | null = null;
  counted(history, step).forEach((session, i, sessions) => {
    const previous = sessions[i - 1];
    if (previous && longestGap(previous.date, session.date, exerciseDates) > LONG_BREAK_DAYS) {
      target = Math.max(target ?? 0, topWeight(previous));
    }
    if (target !== null && topWeight(session) >= target) target = null;
  });
  return target;
}

/** The plan for the set after the logged ones, following any change made to the weight. */
export function nextPlanned(planned: PlannedSet[], logged: PlannedSet[]): PlannedSet | null {
  const i = logged.length;
  if (i >= planned.length) return logged.at(-1) ?? null;
  if (i === 0) return planned[0];
  const shift = logged[i - 1].weight - planned[i - 1].weight;
  return { weight: Math.max(0, planned[i].weight + shift), reps: planned[i].reps };
}

/** Seconds to hold, given the last session with a hold and the days since it. */
export function suggestHold(lastSessionSeconds: number[], daysAway: number | null): number | null {
  const longest = Math.max(0, ...lastSessionSeconds);
  if (longest === 0) return null;
  const days = daysAway ?? 0;
  if (days <= SHORT_BREAK_DAYS) return longest + HOLD_STEP;
  if (days <= LONG_BREAK_DAYS) return longest;
  // A short hold can round to nothing; last time's is kept instead.
  return Math.min(roundToStep(longest * lighterFactor(days), HOLD_STEP) || longest, longest);
}
