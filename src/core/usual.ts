// How many exercises a workout of the owner usually has, learned from the last ones.
import { dayType } from './dayType';
import type { DoneSets } from './dayType';
import type { Focus } from './next';
import { median } from './week';

/** A workout that is over. */
export interface PastSize { exercises: DoneSets[]; focus: Focus | null; isHome: boolean }

const LAST = 10;
const LEAST = 4;                          // workouts to go by, or nothing is said

/**
 * Null when it is not known. They come newest first. On a day for some muscles it goes by those of that kind, when there are enough.
 * One with a single set was a slip or was broken off.
 */
export function usualSize(past: PastSize[], { focus, isHome }: Pick<PastSize, 'focus' | 'isHome'>): number | null {
  const here = past.filter((one) => one.isHome === isHome && one.exercises.reduce((sum, { sets }) => sum + sets, 0) > 1);
  const ofKind = focus ? here.filter((one) => (one.focus ?? dayType(one.exercises)) === focus) : [];
  const own = (ofKind.length >= LEAST ? ofKind : here).slice(0, LAST);
  return own.length < LEAST ? null : Math.round(median(own.map(({ exercises }) => exercises.length)));
}
