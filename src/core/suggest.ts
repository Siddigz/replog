import { daysBetween } from './dates';
import type { LocalDate } from './types';
import { roundToStep } from './units';

export interface PastSet { weight: number; reps: number; suggestedReps: number | null }
export interface PastSession { date: LocalDate; sets: PastSet[] }         // sets in the order done
export interface SuggestInput {
  history: PastSession[];                                                // oldest first, one unit
  today: LocalDate; repMin: number; repMax: number; step: number;
}
export interface PlannedSet { weight: number; reps: number }
export interface Suggestion {
  sets: PlannedSet[];                                                    // empty with no history
  topIndex: number;                                                      // -1 with no history
  daysAway: number | null;
  mode: 'none' | 'progress' | 'repeat' | 'lighter' | 'comeback';
}

// A break longer than this makes the weights lighter and starts a comeback.
const LONG_BREAK_DAYS = 28;

/** The first of the heaviest sets. */
function topIndexOf(sets: PastSet[]): number {
  return sets.reduce((top, set, i) => (set.weight > sets[top].weight ? i : top), 0);
}

function topWeight(session: PastSession): number {
  return session.sets[topIndexOf(session.sets)].weight;
}

function withSets(history: PastSession[]): PastSession[] {
  return history.filter((session) => session.sets.length > 0);
}

function lighterFactor(daysAway: number): number {
  if (daysAway > 112) return 0.7;
  if (daysAway > 56) return 0.8;
  return 0.9;
}

export function suggestSets({ history, today, repMin, repMax, step }: SuggestInput): Suggestion {
  const sessions = withSets(history);
  const last = sessions.at(-1);
  if (!last) return { sets: [], topIndex: -1, daysAway: null, mode: 'none' };

  const daysAway = daysBetween(last.date, today);
  const topIndex = topIndexOf(last.sets);
  const top = last.sets[topIndex];
  const sets = last.sets.map(({ weight, reps }) => ({ weight, reps }));
  const result = (mode: Suggestion['mode']): Suggestion => ({ sets, topIndex, daysAway, mode });

  if (daysAway > LONG_BREAK_DAYS) {
    const factor = lighterFactor(daysAway);
    for (const set of sets) {
      const rounded = roundToStep(set.weight * factor, step);
      // A light weight can round to nothing; last time's weight is kept instead.
      if (rounded > 0) set.weight = Math.min(rounded, set.weight);
    }
    sets[topIndex].reps = Math.min(top.reps, repMax);
    return result('lighter');
  }

  if (daysAway > 14) return result('repeat');

  const target = comebackTarget(history);
  if (target !== null) {
    const aimed = top.suggestedReps ?? repMin;
    sets[topIndex] = top.reps >= aimed
      ? { weight: Math.min(top.weight + step, target), reps: top.reps }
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
export function comebackTarget(history: PastSession[]): number | null {
  let target: number | null = null;
  withSets(history).forEach((session, i, sessions) => {
    const previous = sessions[i - 1];
    if (previous && daysBetween(previous.date, session.date) > LONG_BREAK_DAYS) {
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

export function suggestHold(lastSessionSeconds: number[]): number | null {
  if (lastSessionSeconds.length === 0) return null;
  return Math.max(...lastSessionSeconds) + 5;
}
