// What the widget on the home screen of the phone shows. It keeps this while the app is closed, and never reads the database.
import { addDays, mondayOf, toLocal } from '../core/dates';
import { isHome } from '../core/home';
import type { LocalDate } from '../core/types';
import { STALE_AFTER } from '../core/visits';
import type { Store } from '../data/store';
import type { Changes } from './live';
import { settings } from './settings';

/** With dates and not with "2 days", so that it stays right when the app is not opened for weeks. */
export interface WidgetSnapshot {
  /** The days with a workout since the Monday of last week, and always the last one. Oldest first. */
  days: LocalDate[];
  goal: number;
  /** The workout in progress. Without another set it is over at `until`. */
  open: { since: number; until: number; place: 'gym' | 'home' | null } | null;
}

export async function readWidget(store: Store, now: number, timeZone: string): Promise<WidgetSnapshot> {
  const [goal, open, starts] = await Promise.all([settings(store).get('weeklyGoal'), store.openWorkout(), store.workoutStarts()]);
  // Travelling west can bring back the week before.
  const from = addDays(mondayOf(toLocal(now, timeZone).date), -7);
  const dates = [...new Set(starts.map(({ date }) => date))];
  return {
    days: dates.filter((date, i) => date >= from || i === dates.length - 1),
    goal,
    open: open && {
      since: await store.atGymSince(open.id) ?? open.started_at,
      until: (open.last_set_at ?? open.started_at) + STALE_AFTER,
      place: open.gym_id === null ? null : isHome(open.gym_id) ? 'home' : 'gym',
    },
  };
}

const SOON_MS = 300;

/**
 * Calls `send` soon after opening and after the last of a burst of changes. Timers stand still in the background, so it
 * does so at once when the app is left, and for what changes after that. One that failed is sent again with the next
 * change or when the app is opened. While no widget `isPlaced`, it only does so when the app is left, so that one that is
 * put there while the app is closed has something to show. `again` is for a widget that was just put there.
 */
export function keepSending(
  changes: Changes, send: () => Promise<void>, isOpen: boolean, isPlaced: () => boolean = () => true,
): { stop(): void; show(inFront: boolean): void; again(): void } {
  let isInFront = isOpen;
  let isOld = true;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const sendNow = () => {
    clearTimeout(timer);
    if (!isOld) return;
    isOld = false;
    send().catch(() => { isOld = true; });
  };
  const sendIfPlaced = () => { if (isPlaced()) sendNow(); };
  const sendSoon = () => {
    clearTimeout(timer);
    if (!isInFront) sendIfPlaced();
    else if (isOld) timer = setTimeout(sendIfPlaced, SOON_MS);
  };

  const again = () => {
    isOld = true;
    sendSoon();
  };
  const unsubscribe = changes.subscribe(again);
  sendSoon();
  return {
    again,
    stop() {
      clearTimeout(timer);
      unsubscribe();
    },
    show(inFront) {
      isInFront = inFront;
      if (inFront) sendSoon();
      else sendNow();
    },
  };
}
