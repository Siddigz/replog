// How many exercises a workout of the owner usually has, learned from the last ones.
import { dayType } from './dayType';
import type { DoneSets } from './dayType';
import type { Focus } from './next';
import { median } from './week';

/** A workout that is over. */
export interface PastSize { exercises: DoneSets[]; focus: Focus | null; isHome: boolean }

const LAST = 10;
const LEAST = 4;                          // workouts to go by, or nothing is said

/** `kind` is that of the day it is for, or null when it is of all workouts. */
export interface UsualSize { size: number; kind: Focus | null }

/**
 * Null when it is not known. They come newest first. On a day for some muscles, chosen or
 * clear from what was done `today`, it goes by those of that kind, when there are enough. One with a single set was a slip or was broken off.
 */
export function usualSize(past: PastSize[], { focus, isHome, today }: Pick<PastSize, 'focus' | 'isHome'> & { today: DoneSets[] }): UsualSize | null {
  // Each exercise counts the same, or the kind could come and go from one set to the next.
  const kind = focus ?? dayType(today.map((one) => ({ ...one, sets: 1 })));
  const here = past.filter((one) => one.isHome === isHome && one.exercises.reduce((sum, { sets }) => sum + sets, 0) > 1);
  const ofKind = kind ? here.filter((one) => (one.focus ?? dayType(one.exercises)) === kind) : [];
  const isOfKind = ofKind.length >= LEAST;
  const own = (isOfKind ? ofKind : here).slice(0, LAST);
  if (own.length < LEAST) return null;
  return { size: Math.round(median(own.map(({ exercises }) => exercises.length))), kind: isOfKind ? kind : null };
}
