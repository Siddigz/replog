import { toLocal } from '../core/dates';
import type { LocalDate, Unit } from '../core/types';
import { convert } from '../core/units';
import type { Store } from '../data/store';
import { settings } from './settings';

export interface BodyWeight { id: string; date: LocalDate; measured_at: number | null; value: number; unit: Unit }

/** Oldest first. */
export async function bodyWeights(store: Store): Promise<BodyWeight[]> {
  return (await store.list<BodyWeight>('body_weights'))
    .sort((a, b) => (a.date === b.date ? (a.measured_at ?? 0) - (b.measured_at ?? 0) : a.date < b.date ? -1 : 1));
}

type Weight = Pick<BodyWeight, 'value' | 'unit'>;

/** `last` is the weight as it was saved or typed, and `unit` the one to show it in. */
export interface ShownWeight { last: Weight | null; unit: Unit }

/** What the sheet opens with. Without a unit chosen for body weight it follows the app. */
export async function bodyWeightStart(store: Store): Promise<ShownWeight> {
  const { get } = settings(store);
  const unit = await get('bodyUnit') ?? await get('unit');
  const last = (await bodyWeights(store)).at(-1);
  return { last: last ? { value: last.value, unit: last.unit } : null, unit };
}

export function weightIn(weight: Weight | null, unit: Unit): number | null {
  if (!weight || weight.unit === unit) return weight && weight.value;
  return Math.round(convert(weight.value, weight.unit, unit) * 10) / 10;
}

/** One for each day: saving again corrects it. */
export function saveBodyWeight(
  store: Store, { value, unit }: Weight, now: number, timeZone: string,
): Promise<string> {
  const { date } = toLocal(now, timeZone);
  return store.transaction(async (inside) => {
    const today = (await bodyWeights(inside)).findLast((weight) => weight.date === date);
    return inside.put('body_weights', { ...(today && { id: today.id }), date, measured_at: now, value, unit });
  });
}
