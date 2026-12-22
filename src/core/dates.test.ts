import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, mondayOf, toLocal } from './dates';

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
});
