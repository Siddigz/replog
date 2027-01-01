// Every workout on a calendar: a month under the other, from that of the first workout to this one.
import { addDays, daysBetween, mondayOf, toLocal } from '../core/dates';
import { GROUP_MUSCLES } from '../core/groups';
import type { Group } from '../core/groups';
import type { LocalDate } from '../core/types';
import type { Store } from '../data/store';
import { listText } from './names';
import { longDate } from './past';

/** The order of the dots of a day, and of what explains them. */
export const DOT_GROUPS: readonly Group[] = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms'];

export interface CalendarDay {
  date: LocalDate;
  /** Of the month. */
  day: number;
  when: 'before' | 'today' | 'later';
  /** What was mainly trained, as Days rested counts it. Empty when that is not known, and null without a workout. */
  groups: Group[] | null;
  /** For TalkBack. Null for a day with nothing to say. */
  label: string | null;
}

export interface Month {
  /** Such as "2026-03". */
  key: string;
  title: string;
  /** How many workouts, in words. */
  count: string;
  /** From Sunday to Saturday. Null is a day of another month. */
  weeks: (CalendarDay | null)[][];
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
];

interface Trained { workouts: Set<string>; groups: Set<Group> }

/** Empty without any workout. One that is going on counts from its first set, as in the 12 weeks. */
export async function readCalendar(store: Store, now: number, timeZone: string): Promise<Month[]> {
  const today = toLocal(now, timeZone).date;
  const [exercises, done] = await Promise.all([store.candidates(), store.doneIn()]);
  const groupsOf = new Map(exercises.map(({ id, primary }) => (
    [id, DOT_GROUPS.filter((group) => primary.some((muscle) => GROUP_MUSCLES[group].includes(muscle)))])));

  const trained = new Map<LocalDate, Trained>();
  for (const { date: dated, workoutId, exerciseId } of done) {
    // Travelling west can leave a workout dated after today, which counts as today.
    const date = dated > today ? today : dated;
    const day = trained.get(date) ?? { workouts: new Set(), groups: new Set() };
    trained.set(date, day);
    day.workouts.add(workoutId);
    for (const group of groupsOf.get(exerciseId) ?? []) day.groups.add(group);
  }

  const months: Month[] = [];
  // They come oldest first.
  const [first] = trained.keys();
  for (let start = first && `${first.slice(0, 7)}-01`; start && start <= today; start = nextMonth(start)) {
    months.push(monthOf(start, trained, today));
  }
  return months;
}

/** The first day of the month after the one that starts on `start`. */
const nextMonth = (start: LocalDate): LocalDate => `${addDays(start, 31).slice(0, 7)}-01`;

function monthOf(start: LocalDate, trained: Map<LocalDate, Trained>, today: LocalDate): Month {
  const key = start.slice(0, 7);
  const [year, month] = key.split('-');
  const sunday = addDays(mondayOf(addDays(start, 1)), -1);
  const weeks = Array.from({ length: Math.ceil(daysBetween(sunday, nextMonth(start)) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const date = addDays(sunday, week * 7 + weekday);
      return date.startsWith(key) ? dayOf(date, trained.get(date), today) : null;
    }));
  const workouts = [...trained].reduce((sum, [date, day]) => sum + (date.startsWith(key) ? day.workouts.size : 0), 0);
  return {
    key, weeks,
    title: MONTH_NAMES[Number(month) - 1] + (month === '01' || year !== today.slice(0, 4) ? ` ${year}` : ''),
    count: workouts > 0 ? countText(workouts) : today.startsWith(key) ? 'No workouts yet' : 'No workouts',
  };
}

const countText = (workouts: number): string => `${workouts} ${workouts === 1 ? 'workout' : 'workouts'}`;

function dayOf(date: LocalDate, trained: Trained | undefined, today: LocalDate): CalendarDay {
  const isToday = date === today;
  const groups = trained ? DOT_GROUPS.filter((group) => trained.groups.has(group)) : null;
  const said = trained && [
    isToday ? 'Today' : longDate(date, today),
    ...(trained.workouts.size > 1 ? [countText(trained.workouts.size)] : groups!.length === 0 ? ['workout'] : []),
    ...(groups!.length > 0 ? [listText(groups!).toLowerCase()] : []),
  ].join(', ');
  return {
    date, day: Number(date.slice(8)), when: isToday ? 'today' : date > today ? 'later' : 'before', groups,
    label: said ?? (isToday ? 'Today, no workout yet' : null),
  };
}

/** Where each month is in the list, so that it can open at the last one without drawing those before it. */
export function monthPlaces(
  months: readonly Month[], { top, title, week }: { top: number; title: number; week: number },
): { length: number; offset: number }[] {
  let offset = top;
  return months.map(({ weeks }) => {
    const place = { length: title + weeks.length * week, offset };
    offset += place.length;
    return place;
  });
}
