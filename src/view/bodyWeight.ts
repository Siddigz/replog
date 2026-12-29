import { toLocal } from '../core/dates';
import type { LocalDate, Unit } from '../core/types';
import { convert } from '../core/units';
import type { Store } from '../data/store';
import { settings } from './settings';

export interface BodyWeight { id: string; date: LocalDate; measured_at: number | null; value: number; unit: Unit }

/** Oldest first. */
async function bodyWeights(store: Store): Promise<BodyWeight[]> {
  return (await store.list<BodyWeight>('body_weights'))
    .sort((a, b) => (a.date === b.date ? (a.measured_at ?? 0) - (b.measured_at ?? 0) : a.date < b.date ? -1 : 1));
}

/** What the sheet opens with: the last weight in the unit from settings, or null without one. */
export async function bodyWeightStart(store: Store): Promise<{ value: number | null; unit: Unit }> {
  const unit = await settings(store).get('unit');
  const last = (await bodyWeights(store)).at(-1);
  if (!last) return { value: null, unit };
  return { value: last.unit === unit ? last.value : Math.round(convert(last.value, last.unit, unit) * 10) / 10, unit };
}

/** One for each day: saving again corrects it. */
export function saveBodyWeight(
  store: Store, { value, unit }: { value: number; unit: Unit }, now: number, timeZone: string,
): Promise<string> {
  const { date } = toLocal(now, timeZone);
  return store.transaction(async (inside) => {
    const today = (await bodyWeights(inside)).findLast((weight) => weight.date === date);
    return inside.put('body_weights', { ...(today && { id: today.id }), date, measured_at: now, value, unit });
  });
}
