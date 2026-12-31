// The gym reminders: what each one says, and when. The phone shows them while the app is closed.
import { addDays, daysBetween, mondayOf, toLocal } from '../core/dates';
import { suggestNext } from '../core/next';
import { remindersByDay, usualTime } from '../core/reminders';
import type { DayReminder } from '../core/reminders';
import type { LocalDate } from '../core/types';
import type { Db } from '../data/db';
import type { Store } from '../data/store';
import { currentGym, listGyms } from './gyms';
import { capital, dateText } from './names';
import { readNextStart } from './next';
import type { Pause } from './planning';
import { settings } from './settings';

export interface ReminderText { title: string; text: string }

/** What a day would say, planned or not, so that the buttons of a reminder work while the app is closed. */
export interface PlannedDay extends ReminderText {
  date: LocalDate;
  /** After midnight, on the clock of the phone. */
  minute: number;
  /** About tomorrow, so it has "I'll go" in place of "In 1 hour". */
  isEvening: boolean;
  /** For "Not this week": the first day that can have one again. */
  quietUntil: LocalDate;
  isDue: boolean;
  isPlanned: boolean;
}

/** The phone keeps this until the next one. */
export interface ReminderPlan {
  days: PlannedDay[];
  /** For "In 1 hour". */
  once: ReminderText;
  /** When a workout last began or a set was logged. What was asked for or shown before that is no longer needed. */
  busyAt: number | null;
}

const RECENT_STARTS = 15;
/** After this many days off everything has rested, so what comes first hardly changes, and is not worked out again. */
const ALL_RESTED = 14;

type Due = (date: LocalDate) => Promise<string>;

/**
 * Gives what to train on a day, as Do next would show it first at the chosen gym. The only place where the reminders ask
 * that. It pauses before each day it works out, and names nothing when that fails: a reminder matters more than its muscle.
 */
async function readDue(store: Store, pause: Pause): Promise<Due> {
  const start = await currentStart(store).catch(() => null);
  const last = start?.done.at(-1)?.date;
  if (!start || last === undefined) return async () => '';
  const rested = addDays(last, ALL_RESTED);
  const texts = new Map<LocalDate, string>();
  return async (date) => {
    const day = date > rested ? rested : date;
    const known = texts.get(day);
    if (known !== undefined) return known;
    await pause();
    let text = '';
    try {
      const [first] = suggestNext({ ...start, started: day, today: day });
      if (first) text = `${capital(first.target)} ${/[^s]$/.test(first.target) ? 'is' : 'are'} due.`;
    } catch {
      // Without a muscle.
    }
    texts.set(day, text);
    return text;
  };
}

const currentStart = async (store: Store) => readNextStart(store, await currentGym(store, await listGyms(store)));

const onceText = async (due: Due, today: LocalDate): Promise<ReminderText> => ({ title: 'Time to head to the gym', text: await due(today) });

const noPause: Pause = async () => {};

/** For "Remind in 1 h", without the rest of the plan. */
export const readOnce = async (store: Store, now: number, timeZone: string): Promise<ReminderText> =>
  onceText(await readDue(store, noPause), toLocal(now, timeZone).date);

export async function readReminderPlan(
  store: Store, now: number, timeZone: string, quietUntil: LocalDate | null, pause: Pause = noPause,
): Promise<ReminderPlan> {
  const { get } = settings(store);
  const today = toLocal(now, timeZone);
  const [starts, open, due, isOn, weeklyGoal, daysOff, fixedMinute] = await Promise.all([
    store.workoutStarts(), store.openWorkout(), readDue(store, pause), get('remind'), get('weeklyGoal'), get('daysOff'), get('fixedMinute'),
  ]);
  // Imported ones have a made-up time, so only their days count.
  const own = starts.filter(({ imported }) => !imported).slice(-RECENT_STARTS);
  // One from another time zone has another time here, as in the stats.
  const usual = usualTime(own.map((start) => ({ date: start.date, local: toLocal(start.started_at, timeZone) }))
    .filter(({ date, local }) => local.date === date).map(({ local }) => local.minute));
  // They come oldest first. Only the last one and those of this week matter.
  const dates = starts.map(({ date }) => date).filter((date, i) => i === starts.length - 1 || date >= mondayOf(today.date));
  const days = isOn
    ? remindersByDay({
      now: today, workoutDates: dates, usual, settings: { weeklyGoal, daysOff, fixedMinute }, quietUntil,
      startedOn: open && toLocal(open.started_at, timeZone).date,
    }) : [];
  const begun = own.map((start) => start.started_at);
  if (open) begun.push(open.started_at);
  const newest = own.at(-1);
  const logged = newest ? (await store.setsOf(newest.id)).map((set) => set.logged_at ?? 0) : [];

  const last = dates.at(-1)!;
  const isMorning = fixedMinute === null && usual?.part === 'morning';
  const texts: PlannedDay[] = [];
  for (const { date, minute, forDate, isDue, isPlanned, ...why } of days) {
    texts.push({
      date, minute, isDue, isPlanned, isEvening: forDate > date, quietUntil: addDays(mondayOf(forDate), 7),
      title: forDate === date ? 'Gym today?' : isMorning ? 'Gym tomorrow morning?' : 'Gym tomorrow?',
      text: `${whyText(why, Math.max(0, daysBetween(last, date)))} ${await due(forDate)}`.trimEnd(),
    });
  }
  return {
    days: texts,
    once: await onceText(due, today.date),
    busyAt: begun.length === 0 ? null : Math.max(...begun, ...logged),
  };
}

/** `since` is what the first screen shows on that day. */
function whyText({ reason, days }: Pick<DayReminder, 'reason' | 'days'>, since: number): string {
  if (reason === 'weekly-goal') return `${days} more ${days === 1 ? 'workout' : 'workouts'} to reach this week’s goal.`;
  return `${since} ${since === 1 ? 'day' : 'days'} since your last workout.`;
}

/** Such as "8 pm". */
export function timeText(minute: number): string {
  const hour = Math.floor(minute / 60);
  const past = minute % 60;
  return `${hour % 12 || 12}${past ? `:${String(past).padStart(2, '0')}` : ''} ${hour < 12 ? 'am' : 'pm'}`;
}

// There are no reminders at night.
const EARLIEST = 8 * 60;
const LATEST = 22 * 60;

export const stepMinute = (minute: number, by: 1 | -1): number => Math.min(LATEST, Math.max(EARLIEST, minute + by * 15));

/** What this phone has told the owner once. It is not part of the backup, since another phone has its own settings. */
export type Told = 'notifications' | 'sleep';

export async function wasTold(db: Db, what: Told): Promise<boolean> {
  return (await db.all('SELECT 1 FROM local WHERE key = ?', [`told_${what}`])).length > 0;
}

export function setTold(db: Db, what: Told): Promise<void> {
  return db.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [`told_${what}`, '1']);
}

/** Whether to ask the owner to keep the phone from silencing the app: once, after the first workout that is over. */
export async function offerSleepSettings(db: Db, store: Store): Promise<boolean> {
  if (await wasTold(db, 'sleep') || !await settings(store).get('remind')) return false;
  const [starts, open] = await Promise.all([store.workoutStarts(), store.openWorkout()]);
  return starts.some(({ id, imported }) => !imported && id !== open?.id);
}

/** What to turn on in the settings of the phone before a reminder can show. Null when nothing is in the way. */
export function blockedText(areNotificationsOn: boolean, areRemindersOn: boolean): string | null {
  if (!areNotificationsOn) return 'Turn on notifications';
  return areRemindersOn ? null : 'Turn on reminders';
}

const TOLD_FOR = 14 * 86_400_000;

/** About the last beep or reminder that Android held back, `problems` being newest first. Null when it is long ago. */
export function problemText(problems: { what: 'beep' | 'reminder'; at: number; lateMs: number }[], now: number, timeZone: string): string | null {
  const [last] = problems;
  if (!last || now - last.at > TOLD_FOR) return null;
  const date = dateText(toLocal(last.at, timeZone).date, toLocal(now, timeZone).date);
  return last.what === 'reminder' ? `A reminder on ${date} did not come.` : `The beep came ${Math.round(last.lateMs / 1000)} s late on ${date}.`;
}
