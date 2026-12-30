// The choice between added weight and help, for the exercises that have it, and how it is written.
import { canHaveHelp } from '../core/help';
import { DEFAULT_STEP } from '../core/setup';
import type { Setup } from '../core/setup';
import { loadable } from '../core/suggest';
import type { PastSession } from '../core/suggest';
import type { Unit } from '../core/types';
import { convert } from '../core/units';
import { formatNumber } from './numbers';
import type { DoneSet } from './records';

/** A belt, or the assisted machine. */
export type Side = 'added' | 'help';

export interface Sides {
  start: Side;
  /** What was last done on the other side, or 0 with no reps. */
  other: { weight: number; reps: number | null };
}

/** For the next set. `other` is what is suggested on that side. */
export interface NextSides extends Sides { other: Sides['other'] & { reason: string | null } }

const loadText = (weight: number, unit: Unit): string => (
  weight === 0 ? 'Body weight' : `${weight < 0 ? 'Help ' : '+'}${formatNumber(Math.abs(weight))} ${unit}`);

/** Such as "Help 50 lb", or null for an exercise whose weight is written as a number. */
export const loadOf = (exerciseId: string, weight: number, unit: Unit): string | null =>
  (canHaveHelp(exerciseId) ? loadText(weight, unit) : null);

const sideOf = (weight: number): Side | null => (weight < 0 ? 'help' : weight > 0 ? 'added' : null);

const isOn = (side: Side) => ({ weight }: { weight: number }): boolean => sideOf(weight) === side;

/**
 * What was done on a side, to suggest from: its own sets, and those at body weight that belong to it. With a day of the
 * other side they are only a warm-up. A day with nothing else is one of help, or of both while no weight was ever added.
 * What was done before the first day of a side is what it starts from.
 */
export function onSide<S extends { weight: number }>(
  side: Side, { history, today }: { history: PastSession[]; today: S[] },
): { history: PastSession[]; today: S[] } {
  const isOwn = isOn(side);
  const isOther = isOn(side === 'help' ? 'added' : 'help');
  const first = history.findIndex(({ sets }) => sets.some(isOwn));
  const own = history
    .filter(({ sets }, i) => sets.some(isOwn) || first === -1 || i < first || (side === 'help' && !sets.some(isOther)))
    .map((session) => ({ ...session, sets: session.sets.filter((set) => !isOther(set)) }))
    .filter(({ sets }) => sets.length > 0);
  // Of a warm-up today, only as many sets as the plan has are part of it. After added weight they are easier sets of it.
  const isWarmUp = today.some(isOther) || (side === 'added' && first !== -1);
  let planned = isWarmUp ? own.at(-1)?.sets.filter(({ weight }) => weight === 0).length ?? 0 : Infinity;
  return {
    history: own,
    today: today.filter((set) => {
      if (isOwn(set) && !today.some(isOther)) planned = Infinity;
      return isOwn(set) || (!isOther(set) && planned-- > 0);
    }),
  };
}

/** The side of each set of a day. One at body weight is on that of the set before it, or else of the first that is on one. */
function sidesOver(sets: { weight: number }[]): Side[] {
  let side = sideOf(sets.find(({ weight }) => weight !== 0)?.weight ?? 0) ?? 'help';
  return sets.map(({ weight }) => (side = sideOf(weight) ?? side));
}

/**
 * The side of the next set: that of the last one today, or of last time, unless last time changed sides there. Null while
 * no weight was ever added, when the next weight itself decides. The sets are those with reps.
 */
export function nextSide(history: PastSession[], today: { weight: number }[]): Side | null {
  const isAdded = isOn('added');
  if (!history.some(({ sets }) => sets.some(isAdded)) && !today.some(isAdded)) return null;
  const last = sidesOver(history.at(-1)?.sets ?? []);
  const n = today.length;
  if (last[n] && last[n] !== last[n - 1]) return last[n];
  return sideOf(today.findLast(({ weight }) => weight !== 0)?.weight ?? 0) ?? last[Math.min(n, last.length) - 1] ?? 'added';
}

/** Body weight alone is on the side of the last set that was on one. `sets` are all that were done, oldest first. */
export function sidesFor(weight: number, sets: { weight: number; reps: number }[]): Sides {
  const lastSide = sideOf(sets.findLast((set) => set.weight !== 0)?.weight ?? 0);
  const start = sideOf(weight) ?? lastSide ?? 'added';
  const last = sets.findLast((set) => (sideOf(set.weight) ?? start) !== start);
  return { start, other: last ? { weight: last.weight, reps: last.reps } : { weight: 0, reps: null } };
}

/** The same for a weight in a unit, from the earlier sessions, in the unit of the setup, and the sets of the workout itself. */
export const sidesIn = (exerciseId: string, history: PastSession[], own: DoneSet[], { unit, step }: Setup) =>
  (weight: number, to: Unit): Sides | null => (canHaveHelp(exerciseId) ? sidesFor(weight, [
    ...history.flatMap(({ sets }) => sets).map((set) => ({ ...set, from: unit })),
    ...own.map((set) => ({ weight: set.weight, reps: set.reps ?? 0, suggestedReps: null, from: set.unit })),
  ].filter(({ reps }) => reps > 0).map(({ from, ...set }) => loadable(
    { ...set, weight: convert(set.weight, from, to), ...(from !== to && { converted: true as const }) }, { step: to === unit ? step : DEFAULT_STEP[to] },
  ))) : null);

/** The side that was chosen, for the set after this one. Undefined when that set says which side it is. */
export const sideAfter = (chosen: Side | undefined, weight: number): Side | undefined => (weight === 0 ? chosen : undefined);

/** A number as it is typed, as the weight that is saved. */
export const signed = (side: Side, value: number): number => (side === 'help' && value > 0 ? -value : value);

export interface Suggested { weight: number | null; reps: number | null; seconds: number | null; suggestedReps: number | null }

/** What the boxes start with on a side. `suggestedReps` is null when the reps are only those that were in the box. */
export function suggestedOn(
  { startWeight, suggestion, sides }: {
    startWeight: number | null; suggestion: { weight: number; reps: number } | { seconds: number } | null; sides: Sides | null;
  }, side: Side | null,
): Suggested {
  const reps = suggestion && 'reps' in suggestion ? suggestion.reps : null;
  const seconds = suggestion && 'seconds' in suggestion ? suggestion.seconds : null;
  if (!sides || side === null || side === sides.start) return { weight: startWeight, reps, seconds, suggestedReps: reps };
  const { other } = sides;
  return { weight: other.weight, reps: other.reps ?? reps, seconds, suggestedReps: other.reps };
}
