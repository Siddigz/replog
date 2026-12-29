// The first screen, and starting a workout from it.
import { addDays, daysBetween, mondayOf, toLocal } from '../core/dates';
import type { LocalDate } from '../core/types';
import { closeStale } from '../core/visits';
import type { OpenWorkout, Store } from '../data/store';
import { currentGym, listGyms } from './gyms';
import type { Gym } from './gyms';
import { settings } from './settings';

export interface MapDay { date: LocalDate; trained: boolean; future: boolean; today: boolean }

export interface Home {
  gyms: Gym[];
  gymId: string | null;
  /** Null without any workout. */
  daysSince: number | null;
  /** The days trained since Monday, such as "Mon". */
  week: { days: string[]; goal: number };
  /** Each week starts on Sunday, and the last week is the current one. */
  weeks: MapDay[][];
  open: OpenWorkout | null;
}

const WEEKS = 12;
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export async function readHome(store: Store, now: number, timeZone: string): Promise<Home> {
  const today = toLocal(now, timeZone).date;
  const gyms = await listGyms(store);
  const [gymId, goal, open, starts] = await Promise.all([
    currentGym(store, gyms), settings(store).get('weeklyGoal'), store.openWorkout(), store.workoutStarts(),
  ]);
  // Travelling west can leave a workout dated after today, which counts as today.
  const trained = new Set(starts.map(({ date }) => (date > today ? today : date)));

  const monday = mondayOf(today);
  const sunday = addDays(mondayOf(addDays(today, 1)), -1);
  const mapDay = (date: LocalDate): MapDay => (
    { date, trained: trained.has(date), future: date > today, today: date === today });
  // They come oldest first.
  const last = [...trained].at(-1);

  return {
    gyms, gymId, open,
    daysSince: last === undefined ? null : daysBetween(last, today),
    week: { days: DAY_NAMES.filter((_, i) => trained.has(addDays(monday, i))), goal },
    weeks: Array.from({ length: WEEKS }, (_, week) => Array.from({ length: 7 }, (_, day) =>
      mapDay(addDays(sunday, (week - WEEKS + 1) * 7 + day)))),
  };
}

/** What stands beside the number of days, or alone when there is none. */
export function sinceText(days: number | null): string {
  if (days === null) return 'No workouts yet';
  return `${days === 1 ? 'day' : 'days'} since your last workout`;
}

/** Gives back the workout that is already open, if there is one. */
export function startWorkout(store: Store, gymId: string | null, now: number, timeZone: string): Promise<string> {
  return store.transaction(async (inside) => {
    const open = await inside.openWorkout();
    return open?.id ?? inside.put('workouts', { gym_id: gymId, date: toLocal(now, timeZone).date, started_at: now });
  });
}

/** Ends workouts that were left open, at their last set. One without sets is removed. */
export function closeStaleWorkouts(store: Store, now: number): Promise<void> {
  return store.transaction(async (inside) => {
    for (const { id, started_at: startedAt, last_set_at: lastSetAt } of await inside.openWorkouts()) {
      const close = closeStale({ startedAt, lastSetAt }, now);
      if (close?.empty) await inside.remove('workouts', id);
      else if (close) await inside.put('workouts', { id, ended_at: close.endedAt });
    }
  });
}
