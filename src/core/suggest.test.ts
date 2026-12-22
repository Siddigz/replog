import { describe, expect, it } from 'vitest';
import { comebackTarget, nextPlanned, suggestHold, suggestSets, type PastSession } from './suggest';
import type { LocalDate } from './types';

type Set = [weight: number, reps: number, suggestedReps?: number | null];

const s = (date: LocalDate, ...sets: Set[]): PastSession => ({
  date,
  sets: sets.map(([weight, reps, suggestedReps = null]) => ({ weight, reps, suggestedReps })),
});

const go = (history: PastSession[], today: LocalDate) =>
  suggestSets({ history, today, repMin: 8, repMax: 12, step: 5 });

const old = [s('2026-01-01', [100, 12], [135, 8])];
const back = [...old, s('2026-03-01', [110, 8, 8])];

describe('suggestSets progress', () => {
  it('moves only the heaviest of climbing sets', () => {
    expect(go([s('2026-07-02', [55, 12], [100, 12], [120, 10])], '2026-07-05').sets)
      .toEqual([{ weight: 55, reps: 12 }, { weight: 100, reps: 12 }, { weight: 120, reps: 11 }]);
  });

  it('adds a step at the top of the range', () => {
    expect(go([s('2026-07-02', [100, 12], [120, 12])], '2026-07-05').sets[1])
      .toEqual({ weight: 125, reps: 8 });
  });

  it('adds a step when the suggestion was beaten by 2', () => {
    expect(go([s('2026-07-02', [120, 10, 8])], '2026-07-05').sets[0]).toEqual({ weight: 125, reps: 8 });
  });

  it('keeps the reps done when beating by 2 below the range', () => {
    expect(go([s('2026-07-02', [135, 7, 5])], '2026-07-05').sets[0]).toEqual({ weight: 140, reps: 7 });
  });

  it('treats the first of equal weights as the top set', () => {
    const result = go([s('2026-07-02', [50, 8], [50, 8])], '2026-07-05');
    expect(result.sets).toEqual([{ weight: 50, reps: 9 }, { weight: 50, reps: 8 }]);
    expect(result.topIndex).toBe(0);
  });

  it('only adds reps to a body-weight exercise', () => {
    expect(go([s('2026-07-02', [0, 14])], '2026-07-05').sets[0]).toEqual({ weight: 0, reps: 15 });
  });
});

describe('suggestSets after a break', () => {
  it('still progresses at 14 days', () => {
    expect(go(old, '2026-01-15')).toMatchObject({ mode: 'progress', daysAway: 14 });
  });

  it('repeats last time after more than 14 days', () => {
    expect(go(old, '2026-01-16'))
      .toMatchObject({ mode: 'repeat', sets: [{ weight: 100, reps: 12 }, { weight: 135, reps: 8 }] });
  });

  it('goes to 90% after more than 28 days', () => {
    expect(go(old, '2026-01-30').sets).toEqual([{ weight: 90, reps: 12 }, { weight: 120, reps: 8 }]);
  });

  it('goes to 80% after more than 56 days', () => {
    expect(go(old, '2026-02-27').sets[1].weight).toBe(110);
  });

  it('goes to 70% after more than 112 days', () => {
    expect(go(old, '2026-04-24').sets[1].weight).toBe(95);
  });

  it('never rounds above last time', () => {
    expect(go([s('2026-01-01', [3, 8])], '2026-01-30').sets[0]).toEqual({ weight: 3, reps: 8 });
  });

  it('keeps a light weight that would round to 0', () => {
    expect(go([s('2026-01-01', [2, 8])], '2026-01-30').sets[0]).toEqual({ weight: 2, reps: 8 });
  });

  it('caps the top set reps at the top of the range', () => {
    expect(go([s('2026-01-01', [50, 15], [100, 15])], '2026-01-30').sets)
      .toEqual([{ weight: 45, reps: 15 }, { weight: 90, reps: 12 }]);
  });
});

describe('suggestSets comeback', () => {
  it('adds a full step each time', () => {
    expect(go(back, '2026-03-04')).toMatchObject({ mode: 'comeback', sets: [{ weight: 115, reps: 8 }] });
  });

  it('stops at the old weight', () => {
    expect(go([...old, s('2026-03-01', [133, 8, 8])], '2026-03-04').sets[0].weight).toBe(135);
  });

  it('holds the weight when the reps were missed', () => {
    expect(go([...back, s('2026-03-04', [115, 6, 8])], '2026-03-07').sets[0])
      .toEqual({ weight: 115, reps: 8 });
  });
});

describe('body weight', () => {
  const bodyweight = [s('2026-01-01', [0, 12])];

  it('is never given a weight step after a break', () => {
    for (const today of ['2026-01-16', '2026-01-30', '2026-02-27', '2026-04-24']) {
      expect(go(bodyweight, today).sets[0].weight).toBe(0);
    }
  });

  it('is never given a weight step during a comeback', () => {
    const returned = [...bodyweight, s('2026-03-01', [0, 12, 8])];
    expect(go(returned, '2026-03-04').sets[0].weight).toBe(0);
  });
});

describe('comebackTarget', () => {
  it('clears once the target is reached', () => {
    expect(comebackTarget([...back, s('2026-03-04', [135, 8, 8])])).toBeNull();
  });

  it('keeps the original target through a second break', () => {
    expect(comebackTarget([...back, s('2026-05-01', [90, 8, 8])])).toBe(135);
  });
});

describe('with no history', () => {
  it('suggests nothing', () => {
    expect(go([], '2026-07-05')).toEqual({ sets: [], topIndex: -1, daysAway: null, mode: 'none' });
  });
});

describe('sessions with no sets', () => {
  it('are skipped by suggestSets, including for days away', () => {
    const history = [s('2026-01-01'), ...old, s('2026-01-10')];
    expect(go(history, '2026-01-16')).toEqual(go(old, '2026-01-16'));
    expect(go(history, '2026-01-16').daysAway).toBe(15);
  });

  it('are skipped by comebackTarget, so they do not split a break', () => {
    expect(comebackTarget([...old, s('2026-01-25'), s('2026-02-15', [100, 8])])).toBe(135);
    expect(comebackTarget([s('2026-01-01'), ...back])).toBe(135);
  });

  it('count as no history when there is nothing else', () => {
    const empty = [s('2026-01-01'), s('2026-03-01')];
    expect(go(empty, '2026-07-05')).toEqual({ sets: [], topIndex: -1, daysAway: null, mode: 'none' });
    expect(comebackTarget(empty)).toBeNull();
  });
});

describe('nextPlanned', () => {
  const plan = [{ weight: 55, reps: 12 }, { weight: 100, reps: 12 }];

  it('starts with the first planned set', () => {
    expect(nextPlanned(plan, [])).toEqual({ weight: 55, reps: 12 });
  });

  it('carries a weight change to the next set', () => {
    expect(nextPlanned(plan, [{ weight: 65, reps: 12 }])).toEqual({ weight: 110, reps: 12 });
  });

  it('never shifts below 0', () => {
    expect(nextPlanned([{ weight: 20, reps: 8 }, { weight: 5, reps: 8 }], [{ weight: 0, reps: 8 }]))
      .toEqual({ weight: 0, reps: 8 });
  });

  it('returns the last logged set past the end of the plan', () => {
    expect(nextPlanned(plan, [{ weight: 55, reps: 12 }, { weight: 100, reps: 9 }]))
      .toEqual({ weight: 100, reps: 9 });
  });

  it('returns null with no plan and nothing logged', () => {
    expect(nextPlanned([], [])).toBeNull();
  });
});

describe('suggestHold', () => {
  it('adds 5 seconds to the longest hold', () => {
    expect(suggestHold([60, 45])).toBe(65);
  });

  it('suggests nothing with no holds', () => {
    expect(suggestHold([])).toBeNull();
  });
});
