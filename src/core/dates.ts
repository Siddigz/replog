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

export function mondayOf(d: LocalDate): LocalDate {
  const daysSinceMonday = (new Date(toUtc(d)).getUTCDay() + 6) % 7;
  return addDays(d, -daysSinceMonday);
}

/** The calendar day and minutes after midnight that a moment falls on in a time zone. */
export function toLocal(ms: number, timeZone: string): { date: LocalDate; minute: number } {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, p.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
  };
}
