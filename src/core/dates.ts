import type { LocalDate } from './types';

const DAY_MS = 86_400_000;

// Calendar days are handled as UTC midnights, so daylight saving cannot change a day's length.
function toUtc(d: LocalDate): number {
  const [year, month, day] = d.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

export function daysBetween(from: LocalDate, to: LocalDate): number {
  return (toUtc(to) - toUtc(from)) / DAY_MS;
}

export function addDays(d: LocalDate, n: number): LocalDate {
  return new Date(toUtc(d) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Whether a value is a day that exists, written in full as YYYY-MM-DD. */
export function isLocalDate(value: unknown): value is LocalDate {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && addDays(value, 0) === value;
}

export function mondayOf(d: LocalDate): LocalDate {
  const daysSinceMonday = (new Date(toUtc(d)).getUTCDay() + 6) % 7;
  return addDays(d, -daysSinceMonday);
}

// Making one is slow on a phone, and a screen can ask for hundreds of moments.
const formats = new Map<string, Intl.DateTimeFormat>();

function formatIn(timeZone: string): Intl.DateTimeFormat {
  const known = formats.get(timeZone);
  if (known) return known;
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  formats.set(timeZone, format);
  return format;
}

/** The calendar day and minutes after midnight that a moment falls on in a time zone. */
export function toLocal(ms: number, timeZone: string): { date: LocalDate; minute: number } {
  const parts = Object.fromEntries(formatIn(timeZone).formatToParts(ms).map((p) => [p.type, p.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/** The moment the next calendar day starts in a time zone. */
export function nextMidnight(now: number, timeZone: string): number {
  const MINUTE = 60_000;
  const today = toLocal(now, timeZone);
  // A clock change today makes this land a little before or after midnight.
  const guess = Math.floor(now / MINUTE) * MINUTE + (1440 - today.minute) * MINUTE;
  const there = toLocal(guess, timeZone);
  if (there.date === today.date) return guess + (1440 - there.minute) * MINUTE;
  const midnight = guess - there.minute * MINUTE;
  // In some places a clock change skips midnight itself.
  return toLocal(midnight, timeZone).date === today.date ? guess : midnight;
}
