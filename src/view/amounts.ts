// Weights, reps and seconds as they are shown.
import type { PastSet } from '../core/suggest';
import type { Unit } from '../core/types';
import { convert } from '../core/units';
import { formatNumber } from './numbers';

export const round = (value: number, digits: number): number => Math.round(value * 10 ** digits) / 10 ** digits;

/** In the unit on screen. A converted weight with all its decimals would say more than was measured. */
export const inUnit = (weight: number, from: Unit, to: Unit): number => (from === to ? weight : round(convert(weight, from, to), 1));

/** `load` is what `loadOf` gives, for the exercises that have it. */
export function amountText(
  { weight, reps, seconds, load }: { weight: number; reps: number | null; seconds: number | null; load?: string | null },
): string {
  if (seconds !== null) return `${seconds} s`;
  if (load) return `${load} × ${reps}`;
  return weight > 0 ? `${formatNumber(weight)} × ${reps}` : `${reps} ${reps === 1 ? 'rep' : 'reps'}`;
}

export const shown = ({ weight, converted }: Pick<PastSet, 'weight' | 'converted'>): number => (converted ? round(weight, 1) : weight);
