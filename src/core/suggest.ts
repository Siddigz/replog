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
  elsewhere?: PastSession | null;                                        // the last on another machine, in that unit
  repMin: number; repMax: number; step: number;
  minWeight?: number | null;                                             // with no plates on, if it takes them
  pair?: number | null;                                                  // `pairFor` the bar, if it has one
  help?: boolean;                                                        // `canHaveHelp`: a weight below 0 is help
  isSide?: boolean;                                                      // the history has only the sets with help, or without
  mostReps?: number;                                                     // to go up to at body weight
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
  rested: 'muscle' | 'exercise' | 'side' | null;
}
/** A 'guess' is one set taken from another machine. Its `daysAway` may have made it lighter as well. */
export interface Suggestion extends Reason<'none' | 'guess' | 'progress' | 'repeat' | 'lighter' | 'comeback'> {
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
// The part of the weight on another machine that a first time on this one starts at.
const GUESS_FACTOR = 0.8;
// The same for help or added weight that long, while the other was done.
const LONG_SIDE_DAYS = 56;
const HOLD_STEP = 5;                      // seconds

/** The first of the heaviest sets. */
function topIndexOf(sets: PastSet[]): number {
  return sets.reduce((top, set, i) => (set.weight > sets[top].weight ? i : top), 0);
}

function topWeight(session: PastSession): number {
  return session.sets[topIndexOf(session.sets)].weight;
}

type Bar = Pick<SuggestInput, 'minWeight' | 'pair'>;
type Load = Bar & Pick<SuggestInput, 'step'>;

/** The nearest weight that the bar and plates in pairs make, the lighter one in a tie. One below the bar is not raised. */
function onBar(weight: number, { minWeight, pair }: Bar): number {
  const bar = minWeight ?? 0;
  if (!pair || weight < bar) return weight;
  return bar + Math.ceil((weight - bar) / pair - 0.5 - 1e-9) * pair;
}

/** The same for a step up from `from`: when the nearest one is no heavier, the next one. */
function heavierOnBar(weight: number, from: number, bar: Bar): number {
  const nearest = onBar(weight, bar);
  return nearest > from ? nearest : nearest + (bar.pair ?? 0);
}

/** The same for a weight that must not be more than `from`. */
function lighterOnBar(weight: number, from: number, bar: Bar): number {
  const nearest = onBar(weight, bar);
  return nearest > from ? nearest - (bar.pair ?? 0) : nearest;
}

/** Whether a weight rounded to the step can miss what the bar makes. It then goes to the bar without that rounding. */
function missesBar({ step, minWeight, pair }: Load): boolean {
  return !!pair && (step % pair !== 0 || (minWeight ?? 0) % pair !== 0);
}

/** A converted weight can fall between steps, so it is rounded to one a machine or bar can be set to. */
export function loadable(set: PastSet, load: Load): PastSet {
  const exact = unrounded(set, load);
  return missesBar(load) ? { ...exact, weight: onBar(exact.weight, load) } : exact;
}

/** The same, but still exact if it goes to the bar later. */
function unrounded(set: PastSet, load: Load): PastSet {
  if (!set.converted || set.weight === 0) return set;
  const { step } = load;
  if (set.weight < 0) return { ...set, weight: -Math.max(roundToStep(-set.weight, step), step) };
  const minWeight = load.minWeight ?? 0;
  // The empty weight may itself be converted, so the two are compared as finely as that is rounded.
  const least = roundToStep(set.weight, SMALLEST) >= minWeight ? minWeight : 0;
  if (least > 0 && missesBar(load)) return { ...set, weight: Math.max(set.weight, least) };
  return { ...set, weight: Math.max(roundToStep(set.weight, step), step, least) };
}

/** The sessions as suggestions see them: only sets with reps, and only sessions with such sets. */
function counted({ history, ...load }: Load & Pick<SuggestInput, 'history'>): PastSession[] {
  return history
    .map(({ date, sets }) => ({
      date, sets: sets.filter((set) => set.reps > 0).map((set) => unrounded(set, load)),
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

/** Of the part taken off a weight, each tenth is a step more help. A part of the help itself would be less of it. */
const moreHelp = (daysAway: number, step: number): number => Math.round((1 - lighterFactor(daysAway)) * 10) * step;

/** A step up. Help goes down to body weight first, before any weight is added. The first that is has what it hangs on. */
function stepUp(weight: number, { step, minWeight, help }: Pick<SuggestInput, 'step' | 'minWeight' | 'help'>): number {
  if (weight < 0) return Math.min(0, weight + step);
  return weight === 0 && help ? Math.max(step, minWeight ?? 0) : weight + step;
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

/** The days between two sessions of one side when the other was done between them, or else 0. */
function sideGap(from: LocalDate, to: LocalDate, { isSide, exerciseDates }: Pick<SuggestInput, 'isSide' | 'exerciseDates'>): number {
  return isSide && exerciseDates.some((date) => date > from && date < to) ? daysBetween(from, to) : 0;
}

/** `breakSince`, or the break of the side alone when that asks for less. */
function breakOf(last: LocalDate, input: SuggestInput): ReturnType<typeof breakSince> {
  const reason = breakSince(last, input);
  const days = sideGap(last, input.today, input);
  const mode = days >= LONG_SIDE_DAYS ? 'lighter' : 'repeat';
  if (days <= LONG_BREAK_DAYS || (reason.mode === 'lighter' && (mode === 'repeat' || days <= reason.daysAway!))) return reason;
  return { mode, daysAway: days, rested: 'side' };
}

/** One set for a machine with no history, from the last session on another one. */
function firstGuess({ elsewhere, repMax, step, minWeight, ...training }: SuggestInput): Suggestion | null {
  const done = elsewhere?.sets.filter((set) => set.reps > 0) ?? [];
  if (!elsewhere || done.length === 0) return null;

  const top = done[topIndexOf(done)];
  const { mode, daysAway, rested } = breakSince(elsewhere.date, training);
  const factor = GUESS_FACTOR * (mode === 'lighter' ? lighterFactor(daysAway!) : 1);
  let weight = roundToStep(top.weight * factor, step);
  if (weight > top.weight) weight -= step;
  // Too light for a step: the weight itself, to the quarter below as it may be converted.
  if (weight <= 0) weight = Math.floor(top.weight / SMALLEST) * SMALLEST || top.weight;
  const set = { weight: Math.max(weight, minWeight ?? 0), reps: Math.min(top.reps, repMax) };
  return { sets: [set], topIndex: 0, mode: 'guess', daysAway, rested };
}

export function suggestSets(input: SuggestInput): Suggestion {
  const { repMin, repMax, step } = input;
  const [before, last] = [undefined, ...counted(input)].slice(-2);
  if (!last) {
    return firstGuess(input) ?? { sets: [], topIndex: -1, mode: 'none', daysAway: null, rested: null };
  }

  const reason = breakOf(last.date, input);
  const topIndex = topIndexOf(last.sets);
  const top = last.sets[topIndex];
  const isLighter = reason.mode === 'lighter';
  const sets = last.sets.map(({ weight, reps }) => ({ weight: isLighter ? weight : onBar(weight, input), reps }));
  const result: Suggestion = { sets, topIndex, ...reason };

  if (isLighter) {
    const factor = lighterFactor(reason.daysAway!);
    const minWeight = input.minWeight ?? 0;
    for (const set of sets) {
      if (set.weight < 0) {
        set.weight -= moreHelp(reason.daysAway!, step);
        continue;
      }
      const lighter = set.weight * factor;
      const rounded = missesBar(input) ? lighter : roundToStep(lighter, step);
      // A light weight can round to nothing; last time's weight is kept instead.
      const kept = rounded > 0 ? Math.min(Math.max(rounded, minWeight), set.weight) : set.weight;
      set.weight = lighterOnBar(kept, set.weight, input);
    }
    sets[topIndex].reps = Math.min(top.reps, repMax);
    return result;
  }

  if (reason.mode === 'repeat') return result;

  const target = comebackTarget(input);
  if (target !== null) {
    const aimed = Math.min(top.suggestedReps ?? repMin, repMax);
    sets[topIndex] = top.reps >= aimed
      ? { weight: heavierOnBar(Math.min(stepUp(top.weight, input), target), top.weight, input), reps: Math.min(top.reps, repMax) }
      : { weight: onBar(top.weight, input), reps: aimed };
    return { ...result, mode: 'comeback' };
  }

  const beaten = top.suggestedReps !== null && top.reps >= top.suggestedReps + 2;
  if ((top.weight !== 0 || input.help) && (top.reps >= repMax || beaten)) {
    sets[topIndex] = { weight: heavierOnBar(stepUp(top.weight, input), top.weight, input), reps: Math.min(repMin, top.reps) };
  } else {
    // Heavier only because last time's weight does not fit the bar. Whoever was asked for that and did the old weight
    // again gets the rep, or nothing would ever change. Less than a quarter more comes from converting.
    const isRaised = sets[topIndex].weight - top.weight >= SMALLEST;
    const isAgain = top.suggestedReps !== null && before !== undefined && Math.abs(topWeight(before) - top.weight) < SMALLEST;
    const most = top.weight === 0 ? input.mostReps ?? Infinity : Infinity;
    sets[topIndex].reps = isRaised && !isAgain ? top.reps : Math.max(top.reps, Math.min(top.reps + 1, most));
  }
  return result;
}

/**
 * The top weight from before a long break that has not been reached again, if any, as the bar can make it. Null while the
 * last session had help and that weight was added, or the other way round.
 */
export function comebackTarget(
  { exerciseDates, muscleDates, isSide, ...past }: Omit<SuggestInput, 'elsewhere' | 'today' | 'repMin' | 'repMax'>,
): number | null {
  let target: number | null = null;
  const done = counted(past);
  done.forEach((session, i, sessions) => {
    const previous = sessions[i - 1];
    // Asked first, because looking for the gaps takes a while with years of training.
    const mayBeBreak = previous && daysBetween(previous.date, session.date) > LONG_BREAK_DAYS;
    if (mayBeBreak && (sideGap(previous.date, session.date, { isSide, exerciseDates }) >= LONG_SIDE_DAYS
      || longest(gapsBetween(previous.date, session.date, muscleDates ?? exerciseDates)) > LONG_BREAK_DAYS)) {
      const before = onBar(topWeight(previous), past);
      target = target === null ? before : Math.max(target, before);
    }
    if (target !== null && onBar(topWeight(session), past) >= target) target = null;
  });
  const last = done.at(-1);
  return target !== null && last && target * topWeight(last) < 0 ? null : target;
}

/** The plan for the set after the logged ones, following any change made to the weight. The rest is as in `SuggestInput`. */
export function nextPlanned(
  planned: PlannedSet[], logged: PlannedSet[], minWeight?: number | null, pair?: number | null,
): PlannedSet | null {
  const i = logged.length;
  const last = logged.at(-1);
  if (i >= planned.length) return last ? { weight: onBar(last.weight, { minWeight, pair }), reps: last.reps } : null;
  if (i === 0) return planned[0];
  const done = logged[i - 1].weight;
  // Help in place of added weight, or the other way round, says nothing about the rest of the plan.
  if (done * planned[i - 1].weight < 0) return { ...logged[i - 1] };
  const next = planned[i].weight;
  // Nor does a change carry the next set over body weight to a side that neither is on.
  const most = Math.max(next, done) > 0 ? Infinity : 0;
  // When less than the empty weight was planned or done, that is not raised.
  const least = Math.min(next, done) < 0 ? -Infinity : Math.min(minWeight ?? 0, next, done);
  return { weight: onBar(Math.min(most, Math.max(least, next + done - planned[i - 1].weight)), { minWeight, pair }), reps: planned[i].reps };
}

/** The set after the logged ones in a session that started from a guess: a step up or down if the reps were far off. */
export function nextAfterGuess(
  guess: PlannedSet, logged: PlannedSet[], { step, minWeight }: Pick<SuggestInput, 'step' | 'minWeight'>,
): PlannedSet {
  const last = logged.at(-1);
  if (!last) return guess;
  let { weight } = last;
  if (last.reps >= guess.reps + 2) {
    weight += step;
  } else if (last.reps <= guess.reps - 2) {
    const lighter = Math.max(weight - step, minWeight ?? 0);
    // Never 0, nor heavier when less than the empty weight was done.
    if (lighter > 0) weight = Math.min(lighter, weight);
  }
  return { weight, reps: guess.reps };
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
