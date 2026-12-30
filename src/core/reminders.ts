import { addDays, daysBetween, mondayOf } from './dates';
import type { LocalDate } from './types';

export interface UsualTime { part: 'morning' | 'afternoon' | 'evening'; minute: number }
export interface ReminderSettings { weeklyGoal: number; daysOff: number; fixedMinute: number | null }
export interface Reminder { date: LocalDate; minute: number; forDate: LocalDate; reason: 'days-off' | 'weekly-goal'; days: number }

/** A day that a reminder could be for. `isDue` is false when neither rule asks for one. */
export interface DayReminder extends Reminder { isDue: boolean; isPlanned: boolean }

interface PlanInput {
  now: { date: LocalDate; minute: number }; workoutDates: LocalDate[];
  usual: UsualTime | null; settings: ReminderSettings; quietUntil: LocalDate | null;
  /** The day of a workout in progress. It has no reminder, but only counts as a workout once it has a set. */
  startedOn?: LocalDate | null;
}

export const DEFAULT_REMINDERS: ReminderSettings = { weeklyGoal: 3, daysOff: 3, fixedMinute: null };

const MIN_STARTS = 5;
const RECENT_STARTS = 15;
const AFTERNOON_START = 11 * 60;   // earlier starts are morning ones
const EVENING_START = 17 * 60;
const EVENING_BEFORE = 20 * 60;
const HEADS_UP = 120;            // minutes before the usual time
const EARLIEST = 8 * 60;
const LATEST = 22 * 60;
const DAILY_REMINDERS = 3;
const PLAN_DAYS = 182;

function partOf(minute: number): UsualTime['part'] {
  if (minute < AFTERNOON_START) return 'morning';
  return minute < EVENING_START ? 'afternoon' : 'evening';
}

/** When the owner usually starts, from start times listed oldest first. */
export function usualTime(startMinutes: number[]): UsualTime | null {
  if (startMinutes.length < MIN_STARTS) return null;

  // Newest first, so a tie goes to the part seen first.
  const byPart = new Map<UsualTime['part'], number[]>();
  for (const minute of startMinutes.slice(-RECENT_STARTS).reverse()) {
    const part = partOf(minute);
    byPart.set(part, [...(byPart.get(part) ?? []), minute]);
  }
  const [part, minutes] = [...byPart].reduce((best, next) => (next[1].length > best[1].length ? next : best));

  const sorted = minutes.sort((a, b) => a - b);
  const middle = (sorted.length - 1) / 2;
  return { part, minute: Math.round((sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2) };
}

/**
 * The reminders to schedule, assuming no more workouts: three a day apart, then one a week.
 * The whole plan is meant to be replaced after every workout or app start.
 */
export function planReminders(input: PlanInput): Reminder[] {
  return remindersByDay(input).filter(({ isPlanned }) => isPlanned)
    .map(({ date, minute, forDate, reason, days }) => ({ date, minute, forDate, reason, days }));
}

/** What each coming day would say, one after the other, with those of the plan marked. */
export function remindersByDay({ now, workoutDates, usual, settings, quietUntil, startedOn = null }: PlanInput): DayReminder[] {
  if (workoutDates.length === 0) return [];
  // Travelling west can leave a workout dated after today, which counts as today.
  const notLater = (date: LocalDate) => (date > now.date ? now.date : date);
  const workouts = new Set(workoutDates.map(notLater));
  const silent = startedOn && notLater(startedOn);
  const lastWorkout = [...workouts].reduce((last, date) => (date > last ? date : last));
  const end = addDays(now.date, PLAN_DAYS);

  /** Why to remind about a day, and whether either rule makes it due. */
  const reasonFor = (forDate: LocalDate): Pick<Reminder, 'reason' | 'days'> & { due: boolean } => {
    const since = daysBetween(lastWorkout, forDate);
    if (since >= settings.daysOff) return { due: true, reason: 'days-off', days: since };

    const monday = mondayOf(forDate);
    const done = [...workouts].filter((date) => mondayOf(date) === monday).length;
    const needed = settings.weeklyGoal - done;
    const daysLeft = 7 - daysBetween(monday, forDate);
    if (needed > 0 && needed >= daysLeft) return { due: true, reason: 'weekly-goal', days: needed };

    return { due: false, reason: 'days-off', days: since };
  };

  const timeFor = (forDate: LocalDate): Pick<Reminder, 'date' | 'minute'> => {
    let date = forDate;
    let minute: number;
    if (settings.fixedMinute !== null) {
      minute = settings.fixedMinute;
    } else if (!usual || usual.part === 'morning') {
      date = addDays(forDate, -1);
      minute = EVENING_BEFORE;
    } else {
      minute = usual.minute - HEADS_UP;
    }
    return { date, minute: Math.min(Math.max(minute, EARLIEST), LATEST) };
  };

  const kept = ({ date, minute }: Pick<Reminder, 'date' | 'minute'>): boolean =>
    (date > now.date || (date === now.date && minute > now.minute))
    && !workouts.has(date) && date !== silent
    && (quietUntil === null || date >= quietUntil);

  const reminders: DayReminder[] = [];
  // A reminder is at most a day before the day it is for.
  for (let forDate = now.date; forDate <= addDays(end, 1); forDate = addDays(forDate, 1)) {
    const time = timeFor(forDate);
    // A day with a workout needs no check of its own: it can only be today, and a reminder for today has either
    // passed or falls on a workout day.
    if (time.date > end || !kept(time)) continue;
    const { due: isDue, reason, days } = reasonFor(forDate);
    reminders.push({ ...time, forDate, reason, days, isDue, isPlanned: false });
  }

  // The first one must be for a due day. After the first day that is kept, all are.
  const first = reminders.findIndex(({ isDue }) => isDue);
  if (first < 0) return reminders;
  for (let i = first, count = 1; i < reminders.length; i += count < DAILY_REMINDERS ? 1 : 7, count++) reminders[i].isPlanned = true;
  return reminders;
}
