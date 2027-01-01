import { describe, expect, it } from 'vitest';
import type { FitnotesData } from '../data/fitnotes';
import { WEIGHTS } from '../data/fitnotes';
import { fileSetsOf } from './fileSets';

const TODAY = '2026-05-01';
type FileSet = FitnotesData['sets'][number];
/** Such as `s('2026-03-02', 100, 10)`. */
const s = (date: string, weightLb: number, reps: number | null, more: Partial<FileSet> = {}): Omit<FileSet, 'id'> => ({ exerciseId: 1, date, weightLb, reps, seconds: null, ...more });
const hold = (date: string, seconds: number | null, weightLb = 0) => s(date, weightLb, null, { seconds });
const fileOf = (sets: Omit<FileSet, 'id'>[], { name = 'Seated press', measure = 'reps' as 'reps' | 'time', ...more } = {}): FitnotesData => ({
  exercises: [{ id: 1, name, measure, sets: sets.length }, { id: 2, name: 'Other press', measure, sets: 1 }],
  sets: sets.map((set, i) => ({ id: i + 1, ...set })), bodyWeights: [], ...more,
});
const of = (data: FitnotesData, unit?: 'lb' | 'kg', id: number | typeof WEIGHTS = 1) => fileSetsOf(data, id, unit, TODAY);
/** With plain spaces. */
const whats = (data: FitnotesData, unit?: 'lb' | 'kg') => of(data, unit).rows.map(({ what }) => what.replaceAll('\u00a0', ' '));

describe('the workouts of an exercise in the file', () => {
  it('are newest first, each day with its own sets in the order done', () => {
    const data = fileOf([s('2025-11-06', 90, 8), s('2026-03-02', 100, 10), s('2026-03-02', 100, 8), s('2026-02-20', 95, 9)]);
    expect(of(data).rows).toEqual([
      { key: '2026-03-02', day: 'Mon, Mar 2', what: '100\u00a0lb: 10, 8' },
      { key: '2026-02-20', day: 'Fri, Feb 20', what: '1 set of 9 at 95\u00a0lb' },
      { key: '2025-11-06', day: 'Thu, Nov 6, 2025', what: '1 set of 8 at 90\u00a0lb' },
    ]);
  });

  it.each<[string, Omit<FileSet, 'id'>[], string]>([
    ['the same', [10, 10, 10].map((reps) => s('2026-03-02', 100, reps)), '3 sets of 10 at 100 lb'],
    ['one weight', [10, 10, 8].map((reps) => s('2026-03-02', 72.5, reps)), '72.5 lb: 10, 10, 8'],
    ['several weights', [[60, 10], [80, 8], [0, 1]].map(([weight, reps]) => s('2026-03-02', weight, reps)), '60 lb × 10, 80 lb × 8, 1 rep'],
    ['no weight', [12, 12].map((reps) => s('2026-03-02', 0, reps)), '2 sets of 12'],
    ['no weight and other reps', [12, 9].map((reps) => s('2026-03-02', 0, reps)), '12, 9 reps'],
    ['one that failed', [s('2026-03-02', 100, 1), s('2026-03-02', 100, 0)], '100 lb: 1, 0'],
    ['one without reps, which is not kept', [s('2026-03-02', 100, 10), s('2026-03-02', 200, null)], '1 set of 10 at 100 lb'],
  ])('say in short %s', (_, sets, text) => {
    expect(whats(fileOf(sets))).toEqual([text]);
  });

  it('say the time of a hold, with its weight when it has one', () => {
    const timed = { measure: 'time' as const };
    expect(whats(fileOf([hold('2026-03-02', 30), hold('2026-03-02', 30)], timed))).toEqual(['2 sets of 30 s']);
    expect(whats(fileOf([hold('2026-03-02', 30), hold('2026-03-02', 45)], timed))).toEqual(['30 s, 45 s']);
    expect(whats(fileOf([hold('2026-03-02', 30, 25), hold('2026-03-02', 20, 25)], timed))).toEqual(['25 lb: 30 s, 20 s']);
    expect(whats(fileOf([hold('2026-03-02', 30, 25), hold('2026-03-02', 45)], timed))).toEqual(['25 lb × 30 s, 45 s']);
  });

  it('leave out a day without anything that can be imported, and can be none', () => {
    expect(whats(fileOf([s('2026-03-02', 100, null), s('2026-02-20', 95, 9)]))).toEqual(['1 set of 9 at 95 lb']);
    expect(of(fileOf([s('2026-03-02', 100, null)]))).toEqual({ best: null, rows: [], all: 'See all 0 workouts', last: 'Seated press' });
  });

  it('are only those of this exercise', () => {
    const data = fileOf([s('2026-03-02', 100, 10), s('2026-03-09', 200, 5, { exerciseId: 2 })]);
    expect(of(data)).toMatchObject({ best: 'Heaviest: 100\u00a0lb, 10 reps', rows: [{ key: '2026-03-02' }], last: 'Seated press, last 100\u00a0lb for 10' });
  });

  it('keep the unit of the file', () => {
    const data = fileOf([s('2026-03-02', 132.277, 10, { weightKg: 60 }), s('2026-03-03', 130, 10)]);
    expect(whats(data)).toEqual(['1 set of 10 at 130 lb', '1 set of 10 at 60 kg']);
    expect(of(data).best).toBe('Heaviest: 60\u00a0kg, 10 reps');
  });

  it('have no unit while the file does not say it and none is chosen', () => {
    const data = { ...fileOf([s('2026-03-02', 60, 10), s('2026-03-02', 60, 8), s('2026-02-20', 50, 9)]), asksUnit: true as const };
    expect([of(data).best, ...whats(data), of(data).last]).toEqual(['Heaviest: 60, 10 reps', '60 × 10, 60 × 8', '1 set of 9 at 50', 'Seated press, last 60 for 10']);
    expect([of(data, 'kg').best, ...whats(data, 'kg')]).toEqual(['Heaviest: 60\u00a0kg, 10 reps', '60 kg: 10, 8', '1 set of 9 at 50 kg']);
  });

  it('say that the weight of an assisted one is help, of which the least is best', () => {
    const data = fileOf([s('2026-03-02', 50, 8), s('2026-03-02', 50, 8), s('2026-02-20', 30, 5), s('2026-02-20', 40, 5), s('2026-02-10', 40, 5), s('2026-02-10', 40, 4)], { name: 'Assisted Pull Up' });
    expect(whats(data)).toEqual(['2 sets of 8 with 50 lb of help', 'Help 30 lb × 5, Help 40 lb × 5', 'Help 40 lb: 5, 4']);
    expect(of(data)).toMatchObject({ best: 'Least help: 30\u00a0lb, 5 reps', last: 'Assisted Pull Up, last 50\u00a0lb of help for 8' });
  });

  it('say no help when a set of an assisted one had none', () => {
    const best = (...sets: Parameters<typeof fileOf>[0]) => of(fileOf(sets, { name: 'Assisted Pull Up' })).best;
    expect(best(s('2026-03-02', 50, 8), s('2026-03-02', 0, 3), s('2026-02-20', 0, 5))).toBe('Least help: no help, 5 reps');
    // One that failed does not count, and without any help in the file there is nothing to compare.
    expect(best(s('2026-03-02', 50, 8), s('2026-03-02', 0, 0))).toBe('Least help: 50\u00a0lb, 8 reps');
    expect(best(s('2026-03-02', 0, 8))).toBeNull();
  });
});

describe('the best set in the file', () => {
  it('is the heaviest that was lifted, with the most reps', () => {
    expect(of(fileOf([s('2026-03-02', 120, 6), s('2026-03-01', 120, 8), s('2026-02-02', 110, 12), s('2026-02-02', 140, 0), s('2026-02-02', 150, null)])).best)
      .toBe('Heaviest: 120\u00a0lb, 8 reps');
    expect(of(fileOf([s('2026-03-02', 120, 1)])).best).toBe('Heaviest: 120\u00a0lb, 1 rep');
  });

  it('is the longest hold, and nothing without a weight or a time', () => {
    expect(of(fileOf([hold('2026-03-02', 30), hold('2026-03-01', 75), hold('2026-03-01', null)], { measure: 'time' })).best).toBe('Longest: 75\u00a0s');
    expect(of(fileOf([hold('2026-03-02', 30, 25)], { measure: 'time' })).best).toBe('Longest: 30\u00a0s, 25\u00a0lb');
    expect(of(fileOf([hold('2026-03-02', 0)], { measure: 'time' })).best).toBeNull();
    expect(of(fileOf([s('2026-03-02', 0, 12)])).best).toBeNull();
  });
});

it('the line to compare with has the best set of the last workout', () => {
  expect(of(fileOf([s('2026-03-02', 100, 10), s('2026-03-02', 60, 15), s('2026-02-02', 120, 3)])).last).toBe('Seated press, last 100\u00a0lb for 10');
  expect(of(fileOf([s('2026-03-02', 0, 9), s('2026-03-02', 0, 12)])).last).toBe('Seated press, last 12\u00a0reps');
  expect(of(fileOf([hold('2026-03-02', 45)], { measure: 'time' })).last).toBe('Seated press, last 45\u00a0s');
});

it('the body weights are newest first, in their own unit', () => {
  const weight = (id: number, date: string, time: string, value: number, unit: 'lb' | 'kg' = 'lb') => ({ id, date, time, value, unit });
  const data = { ...fileOf([]), bodyWeights: [weight(1, '2026-03-02', '07:00', 171.5), weight(2, '2026-03-02', '21:00', 173), weight(3, '2025-12-02', '07:00', 78.25, 'kg'), weight(4, '2026-04-02', '07:00', 170)] };
  expect(of(data, undefined, WEIGHTS)).toEqual({
    best: null, last: '', all: 'See all 4 weights', rows: [
      { key: '4', day: 'Thu, Apr 2', what: '170\u00a0lb' }, { key: '2', day: 'Mon, Mar 2', what: '173\u00a0lb' },
      { key: '1', day: 'Mon, Mar 2', what: '171.5\u00a0lb' }, { key: '3', day: 'Tue, Dec 2, 2025', what: '78.25\u00a0kg' },
    ],
  });
});

it('is quick for a large file', () => {
  const day = (i: number) => new Date(Date.UTC(2016, 0, 1 + i)).toISOString().slice(0, 10);
  const data = fileOf(Array.from({ length: 40_000 }, (_, i) => s(day(Math.floor(i / 20)), 100, 10, { exerciseId: i % 20 < 4 ? 1 : 2 })));
  const start = performance.now();
  expect(of(data).rows).toHaveLength(2000);
  expect(performance.now() - start).toBeLessThan(500);
});
