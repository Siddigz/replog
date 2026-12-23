import { daysBetween } from './dates';
import { SMALLEST } from './setup';
import type { LocalDate, Muscle } from './types';
import { roundToStep } from './units';

export interface PastSet {
  weight: number; reps: number; suggestedReps: number | null;
  converted?: true;                                                      // entered in the other unit
}
export interface PastSession { date: LocalDate; sets: PastSet[] }         // sets in the order done
/** What the break rules go by. The dates are oldest first. */
export interface Training {
  exerciseDates: LocalDate[];                                            // of the exercise, on any machine
  muscleDates: LocalDate[] | null;                                       // of its main muscles; null if it has none
  today: LocalDate;
}
export interface SuggestInput extends Training {
  history: PastSession[];                                                // oldest first, one unit
  repMin: number; repMax: number; step: number;
  minWeight?: number | null;                                             // with no plates on, if it takes them
}
export interface PlannedSet { weight: number; reps: number }
/**
 * Why the numbers are what they are. `daysAway` is the length in days of the gap in training that decided,
 * and `rested` is what had it, or null if it was too short to be a break. The gap may already be over, so say
 * "after 40 days without chest", never "40 days since you last trained chest".
 */
export interface Reason<Mode> {
  mode: Mode;
  daysAway: number | null;                                               // null with no history
  rested: 'muscle' | 'exercise' | null;
}
export interface Suggestion extends Reason<'none' | 'progress' | 'repeat' | 'lighter' | 'comeback'> {
  sets: PlannedSet[];                                                    // empty with no history
  topIndex: number;                                                      // -1 with no history
}
export interface HoldSuggestion extends Reason<'none' | 'progress' | 'repeat' | 'lighter'> {
  seconds: number | null;                                                // null with no history
}

// A break longer than this repeats last time.
const SHORT_BREAK_DAYS = 14;
// A break longer than this makes the weights lighter and starts a comeback. Regular training for this long
// makes up for one.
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
function loadable(set: PastSet, step: number, minWeight: number): PastSet {
  if (!set.converted || set.weight <= 0) return set;
  // The empty weight may itself be converted, so the two are compared as finely as that is rounded.
  const least = roundToStep(set.weight, SMALLEST) >= minWeight ? minWeight : 0;
  return { ...set, weight: Math.max(roundToStep(set.weight, step), step, least) };
}

/** The sessions as suggestions see them: only sets with reps, and only sessions with such sets. */
function counted({ history, step, minWeight }: Pick<SuggestInput, 'history' | 'step' | 'minWeight'>): PastSession[] {
  return history
    .map(({ date, sets }) => ({
      date, sets: sets.filter((set) => set.reps > 0).map((set) => loadable(set, step, minWeight ?? 0)),
    }))
    .filter((session) => session.sets.length > 0);
}

// Muscles that count as one for breaks, because the same exercises train them.
const UPPER_BACK: readonly Muscle[] = ['lats', 'middle back', 'traps'];

/** Whether two exercises with these main muscles keep each other from having a break. */
export function shareMuscle(a: Muscle[], b: Muscle[]): boolean {
  const isBack = (muscle: Muscle): boolean => UPPER_BACK.includes(muscle);
  return a.some((muscle) => b.includes(muscle)) || (a.some(isBack) && b.some(isBack));
}

interface Gap { days: number; end: LocalDate }

/** The gaps in training from one date to another. The last one ends at the second date. */
function gapsBetween(from: LocalDate, to: LocalDate, trained: LocalDate[]): Gap[] {
  const ends = [...trained.filter((date) => date > from && date < to), to];
  return ends.map((end, i) => ({ days: daysBetween(ends[i - 1] ?? from, end), end }));
}

const longest = (gaps: Gap[]): number => Math.max(0, ...gaps.map(({ days }) => days));

/** The longest gap that regular training, with no break in it, has not made up for since. */
function longestUnrecovered(gaps: Gap[], from: LocalDate): number {
  let regularSince = from;
  let days = 0;
  for (const gap of gaps) {
    if (gap.days > SHORT_BREAK_DAYS) regularSince = gap.end;
    const recovered = days > SHORT_BREAK_DAYS && daysBetween(regularSince, gap.end) >= LONG_BREAK_DAYS;
    days = recovered ? gap.days : Math.max(days, gap.days);
  }
  return days;
}

function lighterFactor(daysAway: number): number {
  if (daysAway > 112) return 0.7;
  if (daysAway > 56) return 0.8;
  return 0.9;
}

/**
 * The break since a session, or 'progress' if there was none. Only the muscle's rest makes the weights lighter,
 * and only until it has been trained regularly again for long enough.
 */
function breakSince(
  last: LocalDate, { exerciseDates, muscleDates, today }: Training,
): Reason<'progress' | 'repeat' | 'lighter'> {
  const muscleGap = longestUnrecovered(gapsBetween(last, today, muscleDates ?? exerciseDates), last);
  if (muscleGap > SHORT_BREAK_DAYS) {
    return {
      mode: muscleGap > LONG_BREAK_DAYS ? 'lighter' : 'repeat',
      daysAway: muscleGap,
      rested: muscleDates === null ? 'exercise' : 'muscle',
    };
  }
  const lastDone = exerciseDates.reduce((latest, date) => (date > latest ? date : latest), last);
  const exerciseGap = daysBetween(lastDone, today);
  if (exerciseGap > SHORT_BREAK_DAYS) return { mode: 'repeat', daysAway: exerciseGap, rested: 'exercise' };
  return { mode: 'progress', daysAway: muscleGap, rested: null };
}

export function suggestSets(input: SuggestInput): Suggestion {
  const { repMin, repMax, step } = input;
  const last = counted(input).at(-1);
  if (!last) return { sets: [], topIndex: -1, mode: 'none', daysAway: null, rested: null };

  const reason = breakSince(last.date, input);
  const topIndex = topIndexOf(last.sets);
  const top = last.sets[topIndex];
  const sets = last.sets.map(({ weight, reps }) => ({ weight, reps }));
  const result: Suggestion = { sets, topIndex, ...reason };

  if (reason.mode === 'lighter') {
    const factor = lighterFactor(reason.daysAway!);
    const minWeight = input.minWeight ?? 0;
    for (const set of sets) {
      const rounded = roundToStep(set.weight * factor, step);
      // A light weight can round to nothing; last time's weight is kept instead.
      if (rounded > 0) set.weight = Math.min(Math.max(rounded, minWeight), set.weight);
    }
    sets[topIndex].reps = Math.min(top.reps, repMax);
    return result;
  }

  if (reason.mode === 'repeat') return result;

  const target = comebackTarget(input);
  if (target !== null) {
    const aimed = Math.min(top.suggestedReps ?? repMin, repMax);
    sets[topIndex] = top.reps >= aimed
      ? { weight: Math.min(top.weight + step, target), reps: Math.min(top.reps, repMax) }
      : { weight: top.weight, reps: aimed };
    return { ...result, mode: 'comeback' };
  }

  const beaten = top.suggestedReps !== null && top.reps >= top.suggestedReps + 2;
  if (top.weight !== 0 && (top.reps >= repMax || beaten)) {
    sets[topIndex] = { weight: top.weight + step, reps: Math.min(repMin, top.reps) };
  } else {
    sets[topIndex].reps = top.reps + 1;
  }
  return result;
}

/** The top weight from before a long break that has not been reached again, if any. */
export function comebackTarget(
  { exerciseDates, muscleDates, ...past }: Omit<SuggestInput, 'today' | 'repMin' | 'repMax'>,
): number | null {
  let target: number | null = null;
  counted(past).forEach((session, i, sessions) => {
    const previous = sessions[i - 1];
    if (previous && longest(gapsBetween(previous.date, session.date, muscleDates ?? exerciseDates)) > LONG_BREAK_DAYS) {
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

/** Seconds to hold, given the last session with a hold. */
export function suggestHold(
  { last, ...training }: Training & { last: { date: LocalDate; seconds: number[] } | null },
): HoldSuggestion {
  const held = Math.max(0, ...(last?.seconds ?? []));
  if (!last || held === 0) return { seconds: null, mode: 'none', daysAway: null, rested: null };
  const reason = breakSince(last.date, training);
  if (reason.mode === 'progress') return { seconds: held + HOLD_STEP, ...reason };
  if (reason.mode === 'repeat') return { seconds: held, ...reason };
  // A short hold can round to nothing; last time's is kept instead.
  const shorter = roundToStep(held * lighterFactor(reason.daysAway!), HOLD_STEP) || held;
  return { seconds: Math.min(shorter, held), ...reason };
}
