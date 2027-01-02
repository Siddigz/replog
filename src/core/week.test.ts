import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import type { Candidate } from './next';
import type { LocalDate, Muscle } from './types';
import { weekOf } from './week';
import type { SetsDone } from './week';

const today = '2026-07-10';
const ago = (days: number): LocalDate => addDays(today, -days);
const exercise = (id: string, primary: Muscle[], secondary: Muscle[] = []): Candidate => ({ id, name: id, primary, secondary, common: 1 });
const all = [exercise('bench', ['chest'], ['triceps']), exercise('row', ['middle back'], ['lats']), exercise('pulldown', ['lats'])];
const did = (exerciseId: string, sets: number, ...days: number[]): SetsDone[] => days.map((n) => ({ exerciseId, date: ago(n), sets }));
const MUSCLES: [string, readonly Muscle[]][] = [['chest', ['chest']], ['triceps', ['triceps']], ['back', ['lats', 'middle back']]];
const week = (sets: SetsDone[]) => Object.fromEntries(weekOf(new Map(MUSCLES), all, sets, today));
/** A workout in each of the last weeks, without a say in the chest. */
const rows = did('row', 6, 3, 10, 17, 24);

describe('the sets of a week against the usual ones', () => {
  it('are plenty from a quarter more', () => {
    const chest = (sets: number) => week([...rows, ...did('bench', 12, 10, 17, 24), ...did('bench', sets, 3)]).chest;
    expect([12, 14, 15, 20].map(chest)).toEqual(['usual', 'usual', 'plenty', 'plenty']);
  });

  it('are little from half on', () => {
    const chest = (sets: number) => week([...rows, ...did('bench', 12, 10, 17, 24), ...did('bench', sets, 3)]).chest;
    expect([1, 6, 7].map(chest)).toEqual(['little', 'little', 'usual']);
    expect(week([...rows, ...did('bench', 12, 10, 17, 24)]).chest).toBe('little');
  });

  it('are counted half for a muscle trained a little, and once for an area of two muscles', () => {
    const triceps = (sets: number) => week([...rows, ...did('bench', 12, 10, 17, 24), ...did('bench', sets, 3)]).triceps;
    expect([6, 7, 15].map(triceps)).toEqual(['little', 'usual', 'plenty']);
    expect(week([...did('pulldown', 6, 10, 17, 24), ...did('row', 7, 3)]).back).toBe('usual');
  });

  it('on the day of the usual workout are not little, and the day after it not plenty', () => {
    // Once a week: today is the day again, was yesterday, or was three days ago and passed.
    const once = (day: number) => week(did('bench', 20, day, day + 7, day + 14, day + 21, day + 28)).chest;
    expect([7, 1, 0].map(once)).toEqual(['usual', 'usual', 'usual']);
    // Twice a week, before the first of them.
    expect(week(did('bench', 12, 4, 7, 11, 14, 18, 21, 25, 28)).chest).toBe('usual');
  });

  it('take the median, so that one odd week says nothing, and a week without any workout does not count', () => {
    expect(week([...rows, ...did('bench', 12, 3, 17, 24), ...did('bench', 40, 10)]).chest).toBe('usual');
    expect(week([...did('bench', 12, 3, 10, 24, 45)]).chest).toBe('usual');
  });

  it('say nothing with fewer than three weeks before this one, or after a break', () => {
    const usual = (sets: SetsDone[]) => Object.values(week(sets)).every((one) => one === 'usual');
    expect(usual(did('bench', 12, 10, 17).concat(did('bench', 30, 3)))).toBe(true);
    expect(usual(did('bench', 12, 20, 27, 34, 41))).toBe(true);
    // The first week back.
    expect(usual(did('bench', 12, 20, 27, 34, 41).concat(did('row', 3, 2)))).toBe(true);
    // Longer ago than eight weeks.
    expect(usual(did('bench', 12, 10, 17, 64, 71).concat(did('bench', 30, 3)))).toBe(true);
    expect(usual([])).toBe(true);
  });

  it('say nothing of a muscle that most weeks have none of', () => {
    expect(week([...rows, ...did('bench', 8, 3)]).chest).toBe('usual');
  });

  it('count a day after today as today, and nothing of an exercise that is gone', () => {
    expect(week([...rows, ...did('bench', 12, 10, 17, 24), ...did('bench', 15, -1)]).chest).toBe('plenty');
    expect(week([...rows, ...did('gone', 50, 2)]).chest).toBe('usual');
  });
});
