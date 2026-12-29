import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, isLocalDate, mondayOf, nextMidnight, toLocal } from './dates';

describe('daysBetween', () => {
  it('counts whole days across daylight saving', () => {
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2);
  });

  it('counts across a new year', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });
});

describe('addDays', () => {
  it('reaches a leap day', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('isLocalDate', () => {
  it('accepts days that exist, written in full', () => {
    expect(['2026-12-31', '2028-02-29'].every(isLocalDate)).toBe(true);
  });

  it.each(['2026-02-30', '2026-13-01', '2026-3-2', '2026-03-02T00:00', '', null, 20260302])('refuses %j', (value) => {
    expect(isLocalDate(value)).toBe(false);
  });
});

describe('mondayOf', () => {
  it('puts a Sunday in the week that started six days before', () => {
    expect(mondayOf('2026-12-27')).toBe('2026-12-21');
  });

  it('keeps a Monday', () => {
    expect(mondayOf('2026-12-21')).toBe('2026-12-21');
  });
});

describe('toLocal', () => {
  const ms = Date.UTC(2026, 11, 22, 4, 30);

  it('gives the day and time of day in the given time zone', () => {
    expect(toLocal(ms, 'America/New_York')).toEqual({ date: '2026-12-21', minute: 23 * 60 + 30 });
    expect(toLocal(ms, 'UTC')).toEqual({ date: '2026-12-22', minute: 270 });
  });

  it('starts a day at minute 0 at local midnight', () => {
    const midnight = Date.UTC(2026, 11, 22, 5);
    expect(toLocal(midnight, 'America/New_York')).toEqual({ date: '2026-12-22', minute: 0 });
    expect(toLocal(midnight - 1, 'America/New_York')).toEqual({ date: '2026-12-21', minute: 23 * 60 + 59 });
  });
});

describe('nextMidnight', () => {
  const next = (now: string, timeZone: string) => new Date(nextMidnight(Date.parse(now), timeZone)).toISOString();

  it.each([
    ['an ordinary day', '2026-12-22T04:30:20.500Z', 'America/New_York', '2026-12-22T05:00:00.000Z'],
    ['midnight itself', '2026-12-22T05:00:00Z', 'America/New_York', '2026-12-23T05:00:00.000Z'],
    ['a moment before midnight', '2026-12-22T04:59:59.999Z', 'America/New_York', '2026-12-22T05:00:00.000Z'],
    ['a day of 23 hours', '2026-03-08T05:30:00Z', 'America/New_York', '2026-03-09T04:00:00.000Z'],
    ['a day of 25 hours', '2026-11-01T04:30:00Z', 'America/New_York', '2026-11-02T05:00:00.000Z'],
    ['a clock change of half an hour', '2026-04-04T13:30:00Z', 'Australia/Lord_Howe', '2026-04-05T13:30:00.000Z'],
    // In Cairo the clock goes from midnight to 1:00 in April, and from midnight back to 23:00 in October.
    ['a day that starts at 1:00', '2026-04-23T12:00:00Z', 'Africa/Cairo', '2026-04-23T22:00:00.000Z'],
    ['an evening with 23:00 twice', '2026-10-29T12:00:00Z', 'Africa/Cairo', '2026-10-29T22:00:00.000Z'],
  ])('is right on %s', (_, now, timeZone, expected) => {
    expect(next(now, timeZone)).toBe(expected);
  });
});
