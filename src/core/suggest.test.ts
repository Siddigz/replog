import { describe, expect, it } from 'vitest';
import {
  comebackTarget, nextPlanned, suggestHold, suggestSets, type PastSession, type SuggestInput,
} from './suggest';
import type { LocalDate } from './types';

type Set = [weight: number, reps: number, suggestedReps?: number | null];

const s = (date: LocalDate, ...sets: Set[]): PastSession => ({
  date,
  sets: sets.map(([weight, reps, suggestedReps = null]) => ({ weight, reps, suggestedReps })),
});

// Unless told otherwise, the exercise was done only on this machine.
const datesOf = (history: PastSession[]): LocalDate[] =>
  history.filter((session) => session.sets.some((set) => set.reps > 0)).map((session) => session.date);

const go = (history: PastSession[], today: LocalDate, more: Partial<SuggestInput> = {}) =>
  suggestSets({ history, exerciseDates: datesOf(history), today, repMin: 8, repMax: 12, step: 5, ...more });

const target = (history: PastSession[], exerciseDates = datesOf(history)) =>
  comebackTarget({ history, exerciseDates, step: 5 });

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

  it.each([
    [28, '2026-01-29', 'repeat', 135],
    [56, '2026-02-26', 'lighter', 120],
    [112, '2026-04-23', 'lighter', 110],
  ])('is not yet in the next step at exactly %i days', (daysAway, today, mode, weight) => {
    expect(go(old, today)).toMatchObject({ daysAway, mode, sets: [{}, { weight }] });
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

  it('aims for the bottom of the range when nothing was suggested', () => {
    expect(go([...old, s('2026-03-01', [110, 8])], '2026-03-04').sets).toEqual([{ weight: 115, reps: 8 }]);
    expect(go([...old, s('2026-03-01', [110, 7])], '2026-03-04').sets).toEqual([{ weight: 110, reps: 8 }]);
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

  it('is never given a weight step when back from one', () => {
    const returned = [...bodyweight, s('2026-03-01', [0, 12, 8])];
    expect(go(returned, '2026-03-04').sets[0].weight).toBe(0);
  });
});

describe('comebackTarget', () => {
  it('is set by a gap of more than 28 days, not by one of exactly 28', () => {
    expect(target([...old, s('2026-01-29', [110, 8])])).toBeNull();
    expect(target([...old, s('2026-01-30', [110, 8])])).toBe(135);
  });

  it('clears once the target is reached', () => {
    expect(target([...back, s('2026-03-04', [135, 8, 8])])).toBeNull();
  });

  it('keeps the original target through a second break', () => {
    expect(target([...back, s('2026-05-01', [90, 8, 8])])).toBe(135);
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
    expect(target([...old, s('2026-01-25'), s('2026-02-15', [100, 8])])).toBe(135);
    expect(target([s('2026-01-01'), ...back])).toBe(135);
  });

  it('count as no history when there is nothing else', () => {
    const empty = [s('2026-01-01'), s('2026-03-01')];
    expect(go(empty, '2026-07-05')).toEqual({ sets: [], topIndex: -1, daysAway: null, mode: 'none' });
    expect(target(empty)).toBeNull();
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

describe('breaks with the exercise done on other machines', () => {
  const onA = [s('2026-01-01', [200, 10])];
  const everyFourDays = ['2026-01-05', '2026-01-09', '2026-01-13', '2026-01-17', '2026-01-21', '2026-01-25',
    '2026-01-29', '2026-02-02', '2026-02-06', '2026-02-10'];

  it('are no break when it was kept up elsewhere', () => {
    expect(go(onA, '2026-02-12', { exerciseDates: ['2026-01-01', ...everyFourDays] }))
      .toMatchObject({ mode: 'progress', daysAway: 4, sets: [{ weight: 200, reps: 11 }] });
  });

  it('go by the longest gap, not the last one', () => {
    // 40 days off, then twice on another machine.
    expect(go(onA, '2026-02-16', { exerciseDates: ['2026-01-01', '2026-02-10', '2026-02-13'] }))
      .toMatchObject({ mode: 'lighter', daysAway: 40, sets: [{ weight: 180, reps: 10 }] });
  });

  it('count the gap up to today', () => {
    expect(go(onA, '2026-02-13', { exerciseDates: ['2026-01-01', '2026-01-04'] }).daysAway).toBe(40);
  });

  it('ignore dates outside the stretch', () => {
    expect(go(onA, '2026-01-05', { exerciseDates: ['2025-06-01', '2026-01-01', '2026-03-01'] }).daysAway).toBe(4);
  });

  it('include both ends, even when the dates leave them out', () => {
    expect(go(onA, '2026-01-21', { exerciseDates: [] }).daysAway).toBe(20);
  });

  it('are never negative, when travelling west leaves a workout dated tomorrow', () => {
    expect(go(onA, '2025-12-31')).toMatchObject({ mode: 'progress', daysAway: 0 });
  });

  it('start no comeback for a past gap filled elsewhere, and start one when it was not', () => {
    const history = [...onA, s('2026-02-12', [180, 8])];
    expect(target(history, ['2026-01-01', ...everyFourDays, '2026-02-12'])).toBeNull();
    expect(target(history, ['2026-01-01', '2026-02-10', '2026-02-12'])).toBe(200);
  });
});

describe('converted weights', () => {
  const converted = (date: LocalDate, ...sets: [weight: number, reps: number][]): PastSession => ({
    date, sets: sets.map(([weight, reps]) => ({ weight, reps, suggestedReps: null, converted: true })),
  });

  it('are rounded to the step in every set', () => {
    expect(go([converted('2026-07-02', [88.18, 10], [110.23, 10])], '2026-07-05').sets)
      .toEqual([{ weight: 90, reps: 10 }, { weight: 110, reps: 11 }]);
  });

  it('gain a full step from the rounded weight', () => {
    expect(go([converted('2026-07-02', [110.23, 12])], '2026-07-05').sets).toEqual([{ weight: 115, reps: 8 }]);
  });

  it('are never rounded to 0 unless they are 0', () => {
    expect(go([converted('2026-07-02', [2.2, 10], [0, 10])], '2026-07-05').sets.map((set) => set.weight))
      .toEqual([5, 0]);
  });

  it('are rounded when repeated or lighter', () => {
    const history = [converted('2026-01-01', [110.23, 10])];
    expect(go(history, '2026-01-16').sets).toEqual([{ weight: 110, reps: 10 }]);
    expect(go(history, '2026-01-30').sets).toEqual([{ weight: 100, reps: 10 }]);
  });

  it('are rounded in the comeback target', () => {
    expect(target([converted('2026-01-01', [136.69, 8]), s('2026-03-01', [110, 8])])).toBe(135);
    expect(target([s('2026-01-01', [135, 8]), converted('2026-03-01', [134.48, 8])])).toBeNull();
  });

  it('leave a weight entered in the asked unit as it is', () => {
    expect(go([s('2026-07-02', [52, 10])], '2026-07-05').sets).toEqual([{ weight: 52, reps: 11 }]);
  });
});

describe('the empty bar', () => {
  it('is the least the lighter rule suggests', () => {
    expect(go([s('2026-01-01', [50, 10], [60, 10])], '2026-05-01', { minWeight: 45 }).sets)
      .toEqual([{ weight: 45, reps: 10 }, { weight: 45, reps: 10 }]);
  });

  it('does not raise a set that was lighter than it', () => {
    expect(go([s('2026-01-01', [20, 10], [100, 10])], '2026-01-30', { minWeight: 45 }).sets)
      .toEqual([{ weight: 20, reps: 10 }, { weight: 90, reps: 10 }]);
  });
});

describe('reps in a comeback', () => {
  it('never exceed the top of the range when the weight goes up', () => {
    expect(go([...old, s('2026-03-01', [110, 15])], '2026-03-04').sets).toEqual([{ weight: 115, reps: 12 }]);
  });

  it('never exceed it when the suggestion was made for a higher range', () => {
    expect(go([...old, s('2026-03-01', [110, 10, 15])], '2026-03-04').sets).toEqual([{ weight: 110, reps: 12 }]);
    expect(go([...old, s('2026-03-01', [110, 12, 15])], '2026-03-04').sets).toEqual([{ weight: 115, reps: 12 }]);
  });
});

describe('sets with 0 reps', () => {
  it('are left out of the plan and never the top set', () => {
    expect(go([s('2026-07-02', [100, 10], [150, 0])], '2026-07-05'))
      .toMatchObject({ topIndex: 0, sets: [{ weight: 100, reps: 11 }] });
  });

  it('do not reach the comeback target or set it', () => {
    expect(target([...back, s('2026-03-04', [135, 0], [115, 8])])).toBe(135);
    expect(target([s('2026-01-01', [100, 8], [150, 0]), s('2026-03-01', [90, 8])])).toBe(100);
  });

  it('are no history on their own', () => {
    const failed = [s('2026-07-02', [100, 0])];
    expect(go(failed, '2026-07-05')).toEqual({ sets: [], topIndex: -1, daysAway: null, mode: 'none' });
    expect(target(failed)).toBeNull();
  });
});

describe('suggestHold', () => {
  it('adds 5 seconds to the longest hold up to 14 days later', () => {
    expect(suggestHold([60, 45], 3)).toBe(65);
    expect(suggestHold([60, 45], 14)).toBe(65);
    expect(suggestHold([60, 45], null)).toBe(65);
  });

  it.each([[15, 60], [28, 60], [29, 55], [56, 55], [57, 50], [112, 50], [113, 40]])(
    'after %i days suggests %i of 60 seconds', (daysAway, seconds) => {
      expect(suggestHold([45, 60], daysAway)).toBe(seconds);
    });

  it('never goes above last time or to 0', () => {
    expect(suggestHold([3], 29)).toBe(3);
    expect(suggestHold([2], 113)).toBe(2);
  });

  it('suggests nothing with no holds', () => {
    expect(suggestHold([], null)).toBeNull();
  });

  it('ignores holds of 0 seconds', () => {
    expect(suggestHold([0, 30], 3)).toBe(35);
    expect(suggestHold([0], 3)).toBeNull();
  });
});
