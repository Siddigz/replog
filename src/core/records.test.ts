import { describe, expect, it } from 'vitest';
import { isHoldRecord, isRecord, repBests } from './records';

const set = (weight: number, reps: number) => ({ weight, reps });

describe('isRecord', () => {
  it('does not count the first time ever', () => {
    expect(isRecord([], set(100, 8))).toBe(false);
  });

  it('counts a heavier weight than everything before', () => {
    expect(isRecord([set(100, 8)], set(105, 1))).toBe(true);
  });

  it('counts more reps at the same weight', () => {
    expect(isRecord([set(100, 8)], set(100, 9))).toBe(true);
  });

  it('does not count a repeat of an earlier set', () => {
    expect(isRecord([set(100, 8)], set(100, 8))).toBe(false);
  });

  it('does not count when a heavier weight was done for more reps', () => {
    expect(isRecord([set(120, 10)], set(100, 9))).toBe(false);
  });

  it('counts more reps than any set at a heavier weight', () => {
    expect(isRecord([set(120, 5)], set(100, 9))).toBe(true);
  });

  it('never counts a set with 0 reps', () => {
    expect(isRecord([set(100, 8)], set(105, 0))).toBe(false);
  });

  it('ignores earlier sets with 0 reps', () => {
    expect(isRecord([set(150, 0), set(100, 8)], set(105, 5))).toBe(true);
    expect(isRecord([set(100, 0)], set(105, 5))).toBe(false);
  });

  it('takes weights less than 0.2 apart as equal', () => {
    // 50 kg is 110.23 lb, which was imported as 110.
    expect(isRecord([set(110.1, 8)], set(110.23, 8))).toBe(false);
    expect(isRecord([set(110.23, 8)], set(110.1, 9))).toBe(true);
    expect(isRecord([set(110.23, 8)], set(110.1, 8))).toBe(false);
    expect(isRecord([set(110, 8)], set(110.5, 1))).toBe(true);
  });
});

describe('isHoldRecord', () => {
  it('counts a longer hold than any before', () => {
    expect(isHoldRecord([60, 68], 80)).toBe(true);
  });

  it('does not count the first time ever', () => {
    expect(isHoldRecord([], 80)).toBe(false);
  });

  it('does not count a hold that only ties the longest', () => {
    expect(isHoldRecord([60, 80], 80)).toBe(false);
  });

  it('never counts a hold of 0 seconds', () => {
    expect(isHoldRecord([60], 0)).toBe(false);
  });

  it('ignores earlier holds of 0 seconds', () => {
    expect(isHoldRecord([0], 30)).toBe(false);
    expect(isHoldRecord([0, 20], 30)).toBe(true);
  });
});

describe('repBests', () => {
  const on = (weight: number, reps: number, date = '2026-03-01') => ({ weight, reps, date });

  it('a set of 5 counts for 4 reps and says it came from 5', () => {
    const rows = repBests([on(100, 5)]);
    expect(rows.map((row) => row.reps)).toEqual([1, 2, 3, 4, 5]);
    expect(rows[3]).toEqual({ reps: 4, weight: 100, date: '2026-03-01', fromReps: 5 });
  });

  it('gives the heaviest weight done for at least that many reps', () => {
    expect(repBests([on(100, 3), on(80, 1), on(90, 4)]).map((row) => [row.weight, row.fromReps]))
      .toEqual([[100, 3], [100, 3], [100, 3], [90, 4]]);
  });

  it('gives an equal weight to the set with the fewest reps that is enough, then to the earliest', () => {
    const rows = repBests([
      on(100, 3, '2026-03-01'), on(100, 2, '2026-03-05'), on(100, 2, '2026-03-03'),
    ]);
    expect(rows.map((row) => [row.date, row.fromReps]))
      .toEqual([['2026-03-03', 2], ['2026-03-03', 2], ['2026-03-01', 3]]);
  });

  it('takes weights less than 0.2 apart as equal', () => {
    expect(repBests([on(110.23, 2), on(110.1, 1)])[0]).toMatchObject({ weight: 110.1, fromReps: 1 });
    expect(repBests([on(110.5, 2), on(110, 1)])[0]).toMatchObject({ weight: 110.5, fromReps: 2 });
  });

  it('reps above 15 count for 15', () => {
    const rows = repBests([on(50, 20)]);
    expect(rows).toHaveLength(15);
    expect(rows[14]).toEqual({ reps: 15, weight: 50, date: '2026-03-01', fromReps: 20 });
  });

  it('gives at most as many rows as asked', () => {
    expect(repBests([on(100, 8)], 3).map((row) => row.reps)).toEqual([1, 2, 3]);
  });

  it('ignores sets with 0 reps', () => {
    expect(repBests([on(200, 0), on(100, 1)])).toEqual([{ reps: 1, weight: 100, date: '2026-03-01', fromReps: 1 }]);
    expect(repBests([on(200, 0)])).toEqual([]);
  });
});

describe('help from the assisted machine, a weight below 0', () => {
  it('is a record with less help, at body weight, and with weight added', () => {
    const before = [{ weight: -50, reps: 10 }];
    expect(isRecord(before, { weight: -45, reps: 1 })).toBe(true);
    expect(isRecord(before, { weight: 0, reps: 1 })).toBe(true);
    expect(isRecord(before, { weight: -50, reps: 11 })).toBe(true);
    expect(isRecord(before, { weight: -60, reps: 10 })).toBe(false);
    expect(isRecord([...before, { weight: 25, reps: 5 }], { weight: -40, reps: 5 })).toBe(false);
  });

  it('has a best for each number of reps', () => {
    const on = (weight: number, reps: number) => ({ weight, reps, date: '2026-03-01' });
    expect(repBests([on(-50, 4), on(-30, 3), on(0, 2), on(25, 1)]).map(({ weight }) => weight)).toEqual([25, 0, -30, -50]);
  });
});
