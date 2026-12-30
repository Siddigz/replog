// What the phone is told about the rest, so that it can count down and beep while it is locked.
import type { Store } from '../data/store';
import { amountText } from './amounts';
import { readExercise } from './exercise';
import { loadOf } from './help';
import { formatNumber } from './numbers';
import { restLeft } from './rest';
import type { Rest } from './rest';

/** `key` is the same for as long as it is the same rest. The phone never beeps twice for one key. */
export interface RestNotice { key: string; ms: number; title: string; text: string }

/** `stopAllBut` stops the rest that is counted, unless it has this key: that one ends by itself. */
export type RestOrder = { start: RestNotice } | { stopAllBut: string | null };

export function restOrder(
  { rest, next, isHolding, now }: { rest: Rest | null; next: string; isHolding: boolean; now: number },
): RestOrder {
  if (!rest || isHolding) return { stopAllBut: null };
  const { setId, at, seconds } = rest;
  const key = `${setId} ${at} ${seconds}`;
  if (restLeft(rest, now) === 0) return { stopAllBut: key };
  return { start: { key, ms: Math.min(seconds * 1000, at + seconds * 1000 - now), title: 'Rest', text: next } };
}

/** What to do after the rest, such as "Next: 135 lb × 8" or "Next: Help 50 lb × 8". Empty without a suggestion. */
export async function nextText(store: Store, rest: Rest, now: number, timeZone: string): Promise<string> {
  const view = await readExercise(store, rest, now, timeZone);
  const next = view?.suggestion;
  if (!next) return '';
  if ('seconds' in next) return `Next: ${next.seconds} s`;
  const { weight, reps } = next;
  const { unit } = view.setup;
  const load = loadOf(rest.exerciseId, weight, unit) ?? (weight > 0 ? `${formatNumber(weight)} ${unit}` : null);
  return `Next: ${amountText({ weight, reps, seconds: null, load })}`;
}
