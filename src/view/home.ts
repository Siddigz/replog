// The first screen, and starting a workout from it.
import { addDays, daysBetween, mondayOf, toLocal } from '../core/dates';
import type { LocalDate } from '../core/types';
import type { OpenWorkout, Store } from '../data/store';
import { isHome } from '../core/home';
import { currentGym, listGyms, placeOf, withoutHome } from './gyms';
import type { Gym } from './gyms';
import { closeStaleWorkouts } from './openWorkout';
import { settings } from './settings';
import { minutesSince } from './workout';

export interface MapDay { date: LocalDate; trained: boolean; future: boolean; today: boolean }

export interface Home {
  /** Without Home, which can always be chosen. */
  gyms: Gym[];
  /** Where the owner is. */
  gymId: string | null;
  /** Null without any workout. */
  daysSince: number | null;
  /** The days trained since Monday, such as "Mon". */
  week: { days: string[]; goal: number };
  /** Each week starts on Sunday, and the last week is the current one. */
  weeks: MapDay[][];
  open: OpenWorkout | null;
  /** When the time at the gym began, for the workout in progress. */
  openSince: number | null;
}

const WEEKS = 12;
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export async function readHome(store: Store, now: number, timeZone: string): Promise<Home> {
  const today = toLocal(now, timeZone).date;
  const gyms = await listGyms(store);
  const [gymId, goal, open, starts] = await Promise.all([
    placeOf(store, gyms), settings(store).get('weeklyGoal'), store.openWorkout(), store.workoutStarts(),
  ]);
  // Travelling west can leave a workout dated after today, which counts as today.
  const trained = new Set(starts.map(({ date }) => (date > today ? today : date)));

  const monday = mondayOf(today);
  // They come oldest first.
  const last = [...trained].at(-1);

  return {
    gyms: withoutHome(gyms), gymId, open,
    openSince: open && (await store.atGymSince(open.id) ?? open.started_at),
    daysSince: last === undefined ? null : daysBetween(last, today),
    week: { days: DAY_NAMES.filter((_, i) => trained.has(addDays(monday, i))), goal },
    weeks: mapOf(trained, today),
  };
}

export function mapOf(trained: Set<LocalDate>, today: LocalDate): MapDay[][] {
  const sunday = addDays(mondayOf(addDays(today, 1)), -1);
  const mapDay = (date: LocalDate): MapDay => (
    { date, trained: trained.has(date), future: date > today, today: date === today });
  return Array.from({ length: WEEKS }, (_, week) => Array.from({ length: 7 }, (_, day) =>
    mapDay(addDays(sunday, (week - WEEKS + 1) * 7 + day))));
}

/** Such as "At the gym: 42 min". */
export function openText(since: number, gymId: string | null, now: number): string {
  return `${gymId === null ? 'Workout' : isHome(gymId) ? 'At home' : 'At the gym'}: ${minutesSince(since, now)} min`;
}

/** What stands beside the number of days, or alone when there is none. */
export function sinceText(days: number | null): string {
  if (days === null) return 'No workouts yet';
  return `${days === 1 ? 'day' : 'days'} since your last workout`;
}

/** Starts one at the gym that is chosen, or gives back the workout that is already open. */
export function startWorkout(store: Store, now: number, timeZone: string): Promise<string> {
  return store.transaction(async (inside) => {
    await closeStaleWorkouts(inside, now);
    const open = await inside.openWorkout();
    if (open) return open.id;
    const gymId = await currentGym(inside, await listGyms(inside));
    return inside.put('workouts', { gym_id: gymId, date: toLocal(now, timeZone).date, started_at: now });
  });
}
