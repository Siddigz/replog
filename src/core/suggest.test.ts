import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import {
  comebackTarget, loadable, nextAfterGuess, nextPlanned, shareMuscle, suggestHold, suggestSets, type PastSession, type SuggestInput,
} from './suggest';
import type { LocalDate } from './types';

type Set = [weight: number, reps: number, suggestedReps?: number | null];

const s = (date: LocalDate, ...sets: Set[]): PastSession => ({
  date,
  sets: sets.map(([weight, reps, suggestedReps = null]) => ({ weight, reps, suggestedReps })),
});

// Unless told otherwise, the exercise was done only on this machine, and nothing else trained its muscle.
const datesOf = (history: PastSession[]): LocalDate[] =>
  history.filter((session) => session.sets.some((set) => set.reps > 0)).map((session) => session.date);

const go = (history: PastSession[], today: LocalDate, more: Partial<SuggestInput> = {}) =>
  suggestSets({
    history, exerciseDates: datesOf(history), muscleDates: more.exerciseDates ?? datesOf(history), today,
    repMin: 8, repMax: 12, step: 5, ...more,
  });

const target = (history: PastSession[], exerciseDates = datesOf(history), muscleDates: LocalDate[] | null = exerciseDates) =>
  comebackTarget({ history, exerciseDates, muscleDates, step: 5 });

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
    expect(go([], '2026-07-05')).toEqual({ sets: [], topIndex: -1, daysAway: null, rested: null, mode: 'none' });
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
    expect(go(empty, '2026-07-05')).toEqual({ sets: [], topIndex: -1, daysAway: null, rested: null, mode: 'none' });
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

  it('never goes below the lowest weight', () => {
    const [top, back] = [{ weight: 135, reps: 8 }, { weight: 95, reps: 10 }];
    expect(nextPlanned([top, back], [{ weight: 45, reps: 8 }], 45)).toEqual({ weight: 45, reps: 10 });
    expect(nextPlanned([top, back], [{ weight: 100, reps: 8 }], 45)).toEqual({ weight: 60, reps: 10 });
  });

  it('is not raised to the lowest weight when less than that was done', () => {
    const light = [{ weight: 35, reps: 8 }, { weight: 30, reps: 8 }];
    expect(nextPlanned(light, [{ weight: 35, reps: 8 }], 45)).toEqual({ weight: 30, reps: 8 });
    expect(nextPlanned([{ weight: 135, reps: 8 }, { weight: 95, reps: 8 }], [{ weight: 30, reps: 8 }], 45))
      .toEqual({ weight: 30, reps: 8 });
  });

  it('returns the last logged set past the end of the plan', () => {
    expect(nextPlanned(plan, [{ weight: 55, reps: 12 }, { weight: 100, reps: 9 }]))
      .toEqual({ weight: 100, reps: 9 });
  });

  it('returns null with no plan and nothing logged', () => {
    expect(nextPlanned([], [])).toBeNull();
  });
});

describe('the first guess on a new machine', () => {
  const guess = (elsewhere: PastSession | null, more: Partial<SuggestInput> = {}, today = '2026-07-05') =>
    go([], today, { elsewhere, exerciseDates: elsewhere ? [elsewhere.date] : [], ...more });
  const weightFrom = (weight: number, more: Partial<SuggestInput> = {}, converted = false) =>
    guess({
      date: '2026-07-02', sets: [{ weight, reps: 10, suggestedReps: null, ...(converted && { converted: true as const }) }],
    }, more).sets[0].weight;

  it('is one set at 80% of the top weight there, for the same reps', () => {
    expect(guess(s('2026-07-02', [70, 12], [140, 10], [140, 7], [100, 12])))
      .toEqual({ sets: [{ weight: 110, reps: 10 }], topIndex: 0, daysAway: 3, rested: null, mode: 'guess' });
  });

  it('asks for no more reps than the top of the range, but keeps fewer than the bottom', () => {
    expect(guess(s('2026-07-02', [100, 15])).sets).toEqual([{ weight: 80, reps: 12 }]);
    expect(guess(s('2026-07-02', [100, 5])).sets).toEqual([{ weight: 80, reps: 5 }]);
  });

  it('gives way to any history of the machine itself', () => {
    const more = { elsewhere: s('2026-07-03', [140, 10]) };
    expect(go([s('2026-07-02', [50, 10])], '2026-07-05', more))
      .toMatchObject({ mode: 'progress', sets: [{ weight: 50, reps: 11 }] });
    expect(go([s('2026-07-02', [50, 0])], '2026-07-05', more))
      .toMatchObject({ mode: 'guess', sets: [{ weight: 110, reps: 10 }] });
  });

  it('leaves out sets with 0 reps', () => {
    expect(guess(s('2026-07-02', [100, 10], [200, 0])).sets).toEqual([{ weight: 80, reps: 10 }]);
    expect(guess(s('2026-07-02', [200, 0]))).toMatchObject({ mode: 'none', sets: [] });
    expect(guess(null)).toMatchObject({ mode: 'none', sets: [] });
  });

  it.each([
    [14, 160, null], [15, 160, 'muscle'], [28, 160, 'muscle'],
    [29, 145, 'muscle'], [57, 130, 'muscle'], [113, 110, 'muscle'],
  ])('after %i days without the muscle starts 200 at %i', (days, weight, rested) => {
    expect(guess(s('2026-01-01', [200, 10]), {}, addDays('2026-01-01', days)))
      .toEqual({ sets: [{ weight, reps: 10 }], topIndex: 0, daysAway: days, rested, mode: 'guess' });
  });

  it('is rounded only once after a break', () => {
    // 72% of 130 is 93.6. Rounding the 90% first would give 115, and then 90.
    expect(guess(s('2026-01-01', [130, 10]), {}, '2026-01-30').sets[0].weight).toBe(95);
  });

  it('is no lighter when only the exercise was left out', () => {
    expect(guess(s('2026-01-01', [200, 10]), { muscleDates: ['2026-01-01', '2026-01-12', '2026-01-24'] }, '2026-02-02'))
      .toMatchObject({ mode: 'guess', rested: 'exercise', sets: [{ weight: 160 }] });
  });

  it('is never below the empty weight, even when that is more than the weight there', () => {
    expect(weightFrom(100, { minWeight: 85 })).toBe(85);
    expect(weightFrom(50, { minWeight: 75 })).toBe(75);
    expect(weightFrom(200, { minWeight: 75 })).toBe(160);
  });

  it('is never above the weight there, nor 0 unless that was', () => {
    expect(weightFrom(9.5)).toBe(5);                      // 7.6 would round up to 10
    expect(weightFrom(4)).toBe(4);
    expect(weightFrom(2)).toBe(2);
    expect(weightFrom(0)).toBe(0);
  });

  it('is rounded to a step from a converted weight', () => {
    expect(weightFrom(132.28, {}, true)).toBe(105);       // 60 kg
    expect(weightFrom(63.5, { step: 2.5 }, true)).toBe(50);
    expect(weightFrom(9.92, {}, true)).toBe(5);
    expect(weightFrom(2.2046, {}, true)).toBe(2);         // too light for a step, so to a quarter below
  });
});

describe('nextAfterGuess', () => {
  const guess = { weight: 110, reps: 10 };
  const next = (logged: [weight: number, reps: number][], minWeight: number | null = null) =>
    nextAfterGuess(guess, logged.map(([weight, reps]) => ({ weight, reps })), { step: 5, minWeight });

  it('starts with the guess', () => {
    expect(next([])).toEqual(guess);
  });

  it.each([[13, 115], [12, 115], [11, 110], [10, 110], [9, 110], [8, 105], [0, 105]])(
    'after %i reps of 10 suggests %i', (reps, weight) => {
      expect(next([[110, reps]])).toEqual({ weight, reps: 10 });
    });

  it('goes by the last set, however many there were', () => {
    expect(next([[110, 14], [115, 12]])).toEqual({ weight: 120, reps: 10 });
    expect(next([[110, 14], [115, 12], [120, 10]])).toEqual({ weight: 120, reps: 10 });
    expect(next([[110, 14], [115, 12], [120, 10], [120, 7]])).toEqual({ weight: 115, reps: 10 });
  });

  it('goes from the weight done, not the one suggested', () => {
    expect(next([[90, 12]]).weight).toBe(95);
    expect(next([[90, 10]]).weight).toBe(90);
    expect(next([[90, 6]]).weight).toBe(85);
  });

  it('never goes down below the empty weight, or to 0', () => {
    expect(next([[47, 5]], 45).weight).toBe(45);
    expect(next([[45, 5]], 45).weight).toBe(45);
    expect(next([[40, 5]], 45).weight).toBe(40);          // done with less, so not made heavier
    expect(next([[5, 5]]).weight).toBe(5);
    expect(next([[3, 5]]).weight).toBe(3);
    expect(next([[0, 5]]).weight).toBe(0);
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

  it('are not rounded below the empty weight', () => {
    // 17 kg is 37.48 lb, and as an empty weight it is taken as 37.5 lb.
    const history = [converted('2026-01-01', [37.48, 10])];
    const weight = (today: LocalDate) => go(history, today, { minWeight: 37.5 }).sets[0].weight;
    expect([weight('2026-01-04'), weight('2026-01-16'), weight('2026-01-30')]).toEqual([37.5, 37.5, 37.5]);
    expect(comebackTarget({
      history: [...history, s('2026-03-01', [35, 8])], exerciseDates: [], muscleDates: null, step: 5, minWeight: 37.5,
    })).toBe(37.5);
  });

  it('stay below the empty weight when they were lighter than it', () => {
    expect(go([converted('2026-07-02', [22.05, 10], [110.23, 10])], '2026-07-05', { minWeight: 45 }).sets[0].weight)
      .toBe(20);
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
    expect(go(failed, '2026-07-05')).toEqual({ sets: [], topIndex: -1, daysAway: null, rested: null, mode: 'none' });
    expect(target(failed)).toBeNull();
  });
});

describe('breaks by muscle', () => {
  const bench = [s('2026-01-01', [100, 12], [135, 8])];
  // The chest pressed on a machine each week, up to 6 weeks after the last bench.
  const weekly = ['2026-01-01', '2026-01-08', '2026-01-15', '2026-01-22', '2026-01-29', '2026-02-05'];
  const lastTime = [{ weight: 100, reps: 12 }, { weight: 135, reps: 8 }];

  it('repeat last time when only the exercise was left out, however long', () => {
    expect(go(bench, '2026-02-12', { muscleDates: weekly }))
      .toEqual({ sets: lastTime, topIndex: 1, daysAway: 42, rested: 'exercise', mode: 'repeat' });
  });

  it('go lighter when the muscle rested', () => {
    expect(go(bench, '2026-02-12')).toMatchObject({
      mode: 'lighter', daysAway: 42, rested: 'muscle', sets: [{ weight: 90, reps: 12 }, { weight: 120, reps: 8 }],
    });
  });

  it('go by the longest rest of the muscle, though it was trained since', () => {
    expect(go(bench, '2026-02-12', { muscleDates: ['2026-01-01', '2026-02-05', '2026-02-09'] }))
      .toMatchObject({ mode: 'lighter', daysAway: 35, rested: 'muscle' });
  });

  it('name the muscle when it rested over 2 weeks and the exercise longer', () => {
    expect(go(bench, '2026-02-12', { muscleDates: ['2026-01-01', '2026-01-22'] }))
      .toMatchObject({ mode: 'repeat', daysAway: 21, rested: 'muscle', sets: lastTime });
  });

  it.each([['2026-01-15', 'progress', 7, null], ['2026-01-16', 'repeat', 15, 'exercise']])(
    'start for the exercise alone after more than 14 days: %s', (today, mode, daysAway, rested) => {
      expect(go(bench, today, { muscleDates: ['2026-01-01', '2026-01-08'] })).toMatchObject({ mode, daysAway, rested });
    });

  it('are none when the exercise was done lately on another machine', () => {
    expect(go(bench, '2026-02-12', { exerciseDates: ['2026-01-01', '2026-02-05'], muscleDates: weekly }))
      .toMatchObject({ mode: 'progress', daysAway: 7, rested: null });
  });

  it('are followed by a normal session, as only the exercise rested', () => {
    const returned = [...bench, s('2026-02-12', [100, 12, 12], [135, 8, 8])];
    const more = { muscleDates: [...weekly, '2026-02-12'] };
    expect(go(returned, '2026-02-15', more))
      .toMatchObject({ mode: 'progress', rested: null, sets: [{}, { weight: 135, reps: 9 }] });
    expect(target(returned, datesOf(returned), more.muscleDates)).toBeNull();
  });

  it('start a comeback when the muscle rested, and pause it when only the exercise did', () => {
    const muscleDates = ['2026-01-01', '2026-03-01', '2026-03-08', '2026-03-15'];
    expect(target(back, datesOf(back), muscleDates)).toBe(135);
    expect(go(back, '2026-03-04', { muscleDates }))
      .toMatchObject({ mode: 'comeback', rested: null, sets: [{ weight: 115 }] });
    expect(go(back, '2026-03-20', { muscleDates }))
      .toMatchObject({ mode: 'repeat', daysAway: 19, rested: 'exercise', sets: [{ weight: 110, reps: 8 }] });
  });

  it('go by the exercise when its muscles are not known, and say so', () => {
    expect(go(bench, '2026-02-12', { muscleDates: null }))
      .toMatchObject({ mode: 'lighter', daysAway: 42, rested: 'exercise' });
    expect(go(bench, '2026-01-16', { muscleDates: null }))
      .toMatchObject({ mode: 'repeat', daysAway: 15, rested: 'exercise' });
    expect(target(back, datesOf(back), null)).toBe(135);
  });
});

describe('a break the muscle has recovered from', () => {
  const bench = [s('2026-01-01', [100, 12], [135, 8])];
  const lastTime = [{ weight: 100, reps: 12 }, { weight: 135, reps: 8 }];
  const backOn = addDays('2026-01-01', 40);
  /** The chest trained weekly from the day it came back until the given number of days later. */
  const weeklyFor = (days: number): LocalDate[] =>
    Array.from({ length: Math.ceil(days / 7) }, (_, i) => addDays(backOn, 7 * i));
  const after = (days: number) =>
    go(bench, addDays(backOn, days), { muscleDates: ['2026-01-01', ...weeklyFor(days)] });

  it('no longer makes the exercise lighter', () => {
    expect(after(25 * 7)).toEqual({ sets: lastTime, topIndex: 1, daysAway: 215, rested: 'exercise', mode: 'repeat' });
  });

  it('is one with training again for 28 days, not 27', () => {
    expect(after(27)).toMatchObject({
      mode: 'lighter', daysAway: 40, rested: 'muscle', sets: [{ weight: 90, reps: 12 }, { weight: 120, reps: 8 }],
    });
    expect(after(28)).toMatchObject({ mode: 'repeat', daysAway: 68, rested: 'exercise', sets: lastTime });
  });

  it('leaves a later break to decide, though it was shorter', () => {
    // 60 days off, 5 weeks of training, 35 days off, then training again for a week.
    const weeks = [60, 67, 74, 81, 88, 95, 130, 137].map((days) => addDays('2026-01-01', days));
    expect(go(bench, addDays('2026-01-01', 138), { muscleDates: ['2026-01-01', ...weeks] }))
      .toMatchObject({ mode: 'lighter', daysAway: 35, rested: 'muscle', sets: [{}, { weight: 120 }] });
  });

  it.each([27, 28, 29])('needs more than one session, even %i days after it', (days) => {
    const muscleDates = ['2026-01-01', addDays('2026-01-01', 60)];
    expect(go(bench, addDays('2026-01-01', 60 + days), { muscleDates }))
      .toMatchObject({ mode: 'lighter', daysAway: 60, rested: 'muscle', sets: [{}, { weight: 110, reps: 8 }] });
  });

  it('never suggests more the longer the wait after one session', () => {
    const muscleDates = ['2026-01-01', addDays('2026-01-01', 60)];
    const tops = Array.from({ length: 200 }, (_, days) =>
      go(bench, addDays('2026-01-01', 61 + days), { muscleDates }).sets[1].weight);
    expect(tops).toEqual([...tops].sort((x, y) => y - x));
    expect(tops[0]).toBe(110);
  });

  it('stays recovered from through a shorter rest later', () => {
    const lastChest = addDays(backOn, 25 * 7);
    const muscleDates = ['2026-01-01', ...weeklyFor(25 * 7), lastChest];
    expect(go(bench, addDays(lastChest, 20), { muscleDates }))
      .toMatchObject({ mode: 'repeat', daysAway: 20, rested: 'muscle', sets: lastTime });
  });

  it('takes training at most 14 days apart', () => {
    const every = (days: number) => go(bench, addDays(backOn, 2 * days), {
      muscleDates: ['2026-01-01', backOn, addDays(backOn, days)],
    });
    expect(every(14)).toMatchObject({ mode: 'repeat', rested: 'exercise', sets: lastTime });
    expect(every(15)).toMatchObject({ mode: 'lighter', daysAway: 40, sets: [{}, { weight: 120 }] });
  });

  it('leaves a comeback already started to go on step by step', () => {
    const history = [...bench, s(backOn, [110, 8, 8])];
    const today = addDays(backOn, 35);
    const more = { exerciseDates: [...datesOf(history), addDays(backOn, 30)], muscleDates: weeklyFor(35) };
    expect(go(history, today, more)).toMatchObject({ mode: 'comeback', sets: [{ weight: 115, reps: 8 }] });
  });

  it('no longer makes a hold shorter', () => {
    const hold = (days: number) => suggestHold({
      last: { date: '2026-01-01', seconds: [60] }, exerciseDates: ['2026-01-01'],
      muscleDates: ['2026-01-01', ...weeklyFor(days)], today: addDays(backOn, days),
    });
    expect(hold(27)).toEqual({ seconds: 55, daysAway: 40, rested: 'muscle', mode: 'lighter' });
    expect(hold(28)).toEqual({ seconds: 60, daysAway: 68, rested: 'exercise', mode: 'repeat' });
    const oneSession = suggestHold({
      last: { date: '2026-01-01', seconds: [60] }, exerciseDates: ['2026-01-01'],
      muscleDates: ['2026-01-01', backOn], today: addDays(backOn, 28),
    });
    expect(oneSession).toEqual({ seconds: 55, daysAway: 40, rested: 'muscle', mode: 'lighter' });
  });
});

describe('shareMuscle', () => {
  it('takes one muscle in common', () => {
    expect(shareMuscle(['chest'], ['triceps', 'chest'])).toBe(true);
    expect(shareMuscle(['chest'], ['triceps'])).toBe(false);
    expect(shareMuscle([], ['chest'])).toBe(false);
  });

  it('takes the lats, middle back and traps as one, but not the lower back', () => {
    expect(shareMuscle(['lats'], ['middle back'])).toBe(true);
    expect(shareMuscle(['traps'], ['lats'])).toBe(true);
    expect(shareMuscle(['lats'], ['lower back'])).toBe(false);
  });
});

describe('suggestHold', () => {
  const day = '2026-01-01';
  const after = (seconds: number[], days: number, muscleDates: LocalDate[] | null = [day]) =>
    suggestHold({ last: { date: day, seconds }, exerciseDates: [day], muscleDates, today: addDays(day, days) });

  it('adds 5 seconds to the longest hold up to 14 days later', () => {
    expect(after([60, 45], 3)).toEqual({ seconds: 65, daysAway: 3, rested: null, mode: 'progress' });
    expect(after([60, 45], 14)).toMatchObject({ seconds: 65, mode: 'progress' });
  });

  it.each([[15, 60], [28, 60], [29, 55], [56, 55], [57, 50], [112, 50], [113, 40]])(
    'after %i days suggests %i of 60 seconds', (daysAway, seconds) => {
      expect(after([45, 60], daysAway))
        .toEqual({ seconds, daysAway, rested: 'muscle', mode: daysAway > 28 ? 'lighter' : 'repeat' });
    });

  it('repeats last time when only the exercise was left out', () => {
    expect(after([45, 60], 42, [day, '2026-01-12', '2026-01-24', '2026-02-05']))
      .toEqual({ seconds: 60, daysAway: 42, rested: 'exercise', mode: 'repeat' });
  });

  it('goes by the exercise when its muscles are not known', () => {
    expect(after([60], 42, null)).toEqual({ seconds: 55, daysAway: 42, rested: 'exercise', mode: 'lighter' });
  });

  it('never goes above last time or to 0', () => {
    expect(after([3], 29).seconds).toBe(3);
    expect(after([2], 113).seconds).toBe(2);
  });

  it('suggests nothing with no holds', () => {
    const none = { seconds: null, daysAway: null, rested: null, mode: 'none' };
    expect(suggestHold({ last: null, exerciseDates: [], muscleDates: [], today: day })).toEqual(none);
    expect(after([], 3)).toEqual(none);
  });

  it('ignores holds of 0 seconds', () => {
    expect(after([0, 30], 3).seconds).toBe(35);
    expect(after([0], 3)).toMatchObject({ seconds: null, mode: 'none' });
  });
});

describe('a bar that not every weight can be made with', () => {
  const bar = { minWeight: 22, pair: 5 };
  const on = (sets: Set[], more: Partial<SuggestInput> = {}, today: LocalDate = '2026-07-05') =>
    go([s('2026-07-02', ...sets)], today, { ...bar, ...more }).sets.map(({ weight, reps }) => [weight, reps]);

  it('gives the nearest weight that plates in pairs make', () => {
    expect(on([[50, 8], [48, 8], [22, 8]])).toEqual([[52, 8], [47, 8], [22, 8]]);
  });

  it('gives the lighter one in a tie', () => {
    expect(on([[49.5, 8]])).toEqual([[47, 9]]);
  });

  it('goes a step up to one that fits, and to the next one when that would be the same', () => {
    expect(on([[50, 12]])).toEqual([[57, 8]]);
    expect(on([[52, 12]])).toEqual([[57, 8]]);
    expect(on([[52, 12]], { step: 7.5 })).toEqual([[57, 8]]);
  });

  it('is never heavier after a break', () => {
    // 11.4 less a tenth is 10.26, for which 11.5 would be the nearest.
    expect(on([[11.4, 8]], { minWeight: 9, pair: 2.5, step: 2.5 }, '2026-08-15')).toEqual([[9, 8]]);
    expect(on([[50, 8]], {}, '2026-08-15')).toEqual([[47, 8]]);
  });

  it('goes straight from the exact lighter weight to the nearest that fits', () => {
    const after = (weight: number) => on([[weight, 8]], {}, '2026-08-15')[0][0];
    expect([27, 32, 37, 42].map(after)).toEqual([22, 27, 32, 37]);
    // In kg, 26.5 less a tenth is 23.85.
    expect(on([[26.5, 8]], { minWeight: 9, pair: 2.5, step: 2.5 }, '2026-08-15')).toEqual([[24, 8]]);
    // Where the weights fit the step, it is rounded to that as before: 67.5 to 70.
    expect(on([[75, 8]], { minWeight: 45 }, '2026-08-15')).toEqual([[70, 8]]);
  });

  it('goes straight from a weight in the other unit to the nearest that fits', () => {
    const LB = 2.20462262;
    const from = (weight: number, more: Partial<SuggestInput> = {}) => {
      const sets = [{ weight, reps: 8, suggestedReps: null, converted: true as const }];
      return go([{ date: '2026-07-02', sets }], '2026-07-20', { ...bar, ...more }).sets[0].weight;
    };
    expect([17.5, 20].map((kg) => from(kg * LB))).toEqual([37, 42]);
    const kg = { minWeight: 9, pair: 2.5, step: 2.5 };
    expect(from(45 / LB, kg)).toBe(21.5);
    // A bar of 35 lb alone, which is 15.88 kg and counts as 16.
    expect(from(35 / LB, { ...kg, minWeight: 16 })).toBe(16);
    expect(from(100 / LB, { ...kg, minWeight: 20 })).toBe(45);
    expect(loadable({ weight: 20 * LB, reps: 8, suggestedReps: null, converted: true }, { ...bar, step: 5 }).weight).toBe(42);
  });

  it('builds back up to no more than the weight that fits for before the break', () => {
    const history = [s('2026-01-01', [53, 8]), s('2026-03-01', [47, 8, 8])];
    expect(go(history, '2026-03-04', bar)).toMatchObject({ mode: 'comeback', sets: [{ weight: 52, reps: 8 }] });
    history.push(s('2026-03-04', [52, 8, 8]));
    expect(go(history, '2026-03-07', bar)).toMatchObject({ mode: 'progress', sets: [{ weight: 52, reps: 9 }] });
  });

  it('asks for the reps of last time when only the bar makes it heavier', () => {
    expect(on([[50, 8]])).toEqual([[52, 8]]);
    expect(on([[48, 8]])).toEqual([[47, 9]]);
    // A real step up, and a comeback with too few reps, are as usual.
    expect(on([[50, 12]])).toEqual([[57, 8]]);
    const history = [s('2026-01-01', [72, 8]), s('2026-03-01', [50, 6, 8])];
    expect(go(history, '2026-03-04', bar)).toMatchObject({ mode: 'comeback', sets: [{ weight: 52, reps: 8 }] });
    // 45 kg in lb is a little less than 99.25, which is only from the converting.
    const sets = [{ weight: 99.208, reps: 8, suggestedReps: null, converted: true as const }];
    expect(go([{ date: '2026-07-02', sets }], '2026-07-05', { minWeight: 19.25, pair: 5 }).sets).toEqual([{ weight: 99.25, reps: 9 }]);
  });

  it('asks for one more rep when the weight that fits was suggested and the old one was done again', () => {
    const history = [s('2026-07-02', [50, 8])];
    const asked: number[][] = [];
    for (const day of ['2026-07-05', '2026-07-08', '2026-07-11', '2026-07-14', '2026-07-17', '2026-07-20']) {
      const { weight, reps } = go(history, day, bar).sets[0];
      asked.push([weight, reps]);
      history.push(s(day, [50, reps, reps]));
    }
    expect(asked).toEqual([[52, 8], [52, 9], [52, 10], [52, 11], [52, 12], [57, 8]]);
    // Without a suggestion the same weight twice says nothing.
    expect(go([s('2026-07-02', [50, 8]), s('2026-07-05', [50, 8])], '2026-07-08', bar).sets).toEqual([{ weight: 52, reps: 8 }]);
  });

  it('never swings, stalls or leaves the bar in 60 sessions', () => {
    for (const { first, most } of [{ first: 50, most: Infinity }, { first: 48, most: Infinity }, { first: 50, most: 90 }]) {
      const history = [s('2026-01-01', [first, 8])];
      const weights: number[] = [];
      for (let i = 1; i <= 60; i++) {
        const date = addDays('2026-01-01', i * 4);
        const { weight, reps } = go(history, date, bar).sets[0];
        weights.push(weight);
        // Reps fall as it gets near the most that can be lifted.
        const done = Math.max(1, Math.min(reps, Math.floor(30 * (most / weight - 1))));
        history.push(s(date, [weight, done, reps]));
      }
      expect(weights.every((weight) => (weight - 22) % 5 === 0)).toBe(true);
      expect(weights).toEqual([...weights].sort((a, b) => a - b));
      // Five sessions for each weight, until it is the most that goes 12 times.
      const steps = new Set(weights).size;
      if (most === Infinity) expect(steps).toBeGreaterThanOrEqual(12);
      else expect(weights.at(-1)).toBe(67);
    }
  });

  it('leaves a weight below the bar as it is', () => {
    expect(on([[20, 8]])).toEqual([[20, 9]]);
  });

  it('changes nothing where the weights fit', () => {
    for (const weight of [45, 95, 100, 135, 185]) {
      for (const reps of [6, 12]) {
        for (const today of ['2026-07-05', '2026-07-20', '2026-08-15', '2026-12-01']) {
          const history = [s('2026-07-02', [weight, reps], [95, 10])];
          expect(go(history, today, { minWeight: 45, pair: 5 })).toEqual(go(history, today, { minWeight: 45 }));
        }
      }
    }
  });

  it('holds for the sets that follow', () => {
    const planned = [{ weight: 52, reps: 9 }, { weight: 52, reps: 8 }];
    expect(nextPlanned(planned, [{ weight: 48, reps: 9 }], 22, 5)).toEqual({ weight: 47, reps: 8 });
    expect(nextPlanned(planned, [{ weight: 52, reps: 9 }, { weight: 50, reps: 7 }], 22, 5)).toEqual({ weight: 52, reps: 7 });
    expect(nextPlanned(planned, [{ weight: 48, reps: 9 }], 22)).toEqual({ weight: 48, reps: 8 });
  });
});

// Help is a weight below 0.
describe('with help from the assisted machine', () => {
  const next = (sets: Set[], more: Partial<SuggestInput> = {}) => go([s('2026-07-02', ...sets)], '2026-07-05', { help: true, ...more }).sets;

  it('takes off help, then is body weight, then adds weight', () => {
    expect(next([[-10, 12]])).toEqual([{ weight: -5, reps: 8 }]);
    expect(next([[-5, 12]])).toEqual([{ weight: 0, reps: 8 }]);
    expect(next([[0, 12]])).toEqual([{ weight: 5, reps: 8 }]);
    expect(next([[5, 12]])).toEqual([{ weight: 10, reps: 8 }]);
  });

  it('goes by the step, and stops at body weight on the way', () => {
    expect(next([[-10, 12]], { step: 10 })).toEqual([{ weight: 0, reps: 8 }]);
    expect(next([[-3, 12]], { step: 10 })).toEqual([{ weight: 0, reps: 8 }]);
    expect(next([[0, 12]], { step: 2.5 })).toEqual([{ weight: 2.5, reps: 8 }]);
  });

  it('asks for one more rep first', () => {
    expect(next([[-10, 9]])).toEqual([{ weight: -10, reps: 10 }]);
    expect(next([[0, 9]])).toEqual([{ weight: 0, reps: 10 }]);
  });

  it('takes off a step after 2 reps more than suggested', () => {
    expect(next([[-10, 10, 8]])).toEqual([{ weight: -5, reps: 8 }]);
    expect(next([[0, 10, 8]])).toEqual([{ weight: 5, reps: 8 }]);
  });

  it('counts the least help as the heaviest, also beside a set without any', () => {
    expect(next([[-50, 12], [-30, 9]])).toEqual([{ weight: -50, reps: 12 }, { weight: -30, reps: 10 }]);
    expect(next([[0, 5], [-50, 8]])).toEqual([{ weight: 0, reps: 6 }, { weight: -50, reps: 8 }]);
    expect(next([[-50, 8], [25, 5]])).toEqual([{ weight: -50, reps: 8 }, { weight: 25, reps: 6 }]);
  });

  it('gives a step more help for each step of a break, and never less', () => {
    const after = (today: LocalDate, ...sets: Set[]) => go([s('2026-01-01', ...sets)], today, { help: true });
    expect(after('2026-01-20', [-50, 10])).toMatchObject({ mode: 'repeat', sets: [{ weight: -50, reps: 10 }] });
    expect(after('2026-02-05', [-50, 10])).toMatchObject({ mode: 'lighter', sets: [{ weight: -55, reps: 10 }] });
    expect(after('2026-03-05', [-50, 10])).toMatchObject({ mode: 'lighter', sets: [{ weight: -60, reps: 10 }] });
    expect(after('2026-05-05', [-50, 10])).toMatchObject({ mode: 'lighter', sets: [{ weight: -65, reps: 10 }] });
    expect(after('2026-02-05', [-3, 10]).sets).toEqual([{ weight: -8, reps: 10 }]);
  });

  it('keeps body weight and takes off added weight as ever after a break', () => {
    const after = (...sets: Set[]) => go([s('2026-01-01', ...sets)], '2026-03-05', { help: true }).sets;
    expect(after([0, 14])).toEqual([{ weight: 0, reps: 12 }]);
    expect(after([50, 8])).toEqual([{ weight: 40, reps: 8 }]);
    expect(after([-20, 10], [0, 8], [50, 5])).toEqual([{ weight: -30, reps: 10 }, { weight: 0, reps: 8 }, { weight: 40, reps: 5 }]);
  });

  it('builds back up to less help', () => {
    const history = [s('2026-01-01', [-50, 10]), s('2026-03-05', [-60, 10, 10])];
    expect(target(history)).toBe(-50);
    expect(go(history, '2026-03-08', { help: true })).toMatchObject({ mode: 'comeback', sets: [{ weight: -55, reps: 10 }] });
    expect(target([...history, s('2026-03-08', [-55, 10]), s('2026-03-11', [-50, 10])])).toBeNull();
  });

  it('builds back up from help to body weight, and from there to added weight', () => {
    const from = (weight: number, now: number, step = 5) =>
      go([s('2026-01-01', [weight, 8]), s('2026-03-05', [now, 8, 8])], '2026-03-08', { help: true, step });
    expect(from(0, -5)).toMatchObject({ mode: 'comeback', sets: [{ weight: 0, reps: 8 }] });
    expect(from(20, 0)).toMatchObject({ mode: 'comeback', sets: [{ weight: 5, reps: 8 }] });
  });

  it('does not aim for added weight with help, nor the other way round', () => {
    const history = [s('2026-01-01', [25, 6]), s('2026-02-05', [-50, 10])];
    expect(target(history)).toBeNull();
    expect(go(history, '2026-02-08', { help: true })).toMatchObject({ mode: 'progress', sets: [{ weight: -50, reps: 11 }] });
    // It still counts on the next day with added weight.
    expect(target([...history, s('2026-02-11', [10, 6])])).toBe(25);
    expect(target([s('2026-01-01', [-20, 6]), s('2026-02-05', [-30, 6]), s('2026-02-08', [10, 6])])).toBeNull();
  });

  it('adds at least what a belt weighs with no plates on', () => {
    expect(next([[0, 12]], { minWeight: 10 })).toEqual([{ weight: 10, reps: 8 }]);
    expect(next([[-5, 12]], { minWeight: 10 })).toEqual([{ weight: 0, reps: 8 }]);
    expect(next([[10, 12]], { minWeight: 10 })).toEqual([{ weight: 15, reps: 8 }]);
    expect(go([s('2026-01-01', [20, 8]), s('2026-03-05', [0, 8, 8])], '2026-03-08', { help: true, minWeight: 10 }))
      .toMatchObject({ mode: 'comeback', sets: [{ weight: 10, reps: 8 }] });
  });

  it('rounds converted help to a step, and never to nothing', () => {
    const set = (weight: number) => loadable({ weight, reps: 8, suggestedReps: null, converted: true }, { step: 5 }).weight;
    expect(set(-44.09)).toBe(-45);
    expect(set(-1.1)).toBe(-5);
  });

  describe('the next set', () => {
    const after = (planned: number[], ...logged: number[]) => nextPlanned(
      planned.map((weight) => ({ weight, reps: 8 })), logged.map((weight) => ({ weight, reps: 6 })));

    it('follows a change on the same side', () => {
      expect(after([-50, -40], -60)).toEqual({ weight: -50, reps: 8 });
      expect(after([0, 0], -10)).toEqual({ weight: -10, reps: 8 });
      expect(after([0, 0], 10)).toEqual({ weight: 10, reps: 8 });
    });

    it('is never carried over body weight to the other side', () => {
      expect(after([-50, -40], 0)).toEqual({ weight: 0, reps: 8 });
      expect(after([25, 5], 10)).toEqual({ weight: 0, reps: 8 });
      expect(after([-10, 0], 0)).toEqual({ weight: 0, reps: 8 });
    });

    it('repeats the one just done when that was on the other side than planned', () => {
      expect(after([-50, -40, -30], 25)).toEqual({ weight: 25, reps: 6 });
      expect(after([25, 35], -50)).toEqual({ weight: -50, reps: 6 });
    });

    it('goes on with the plan when that crosses body weight itself', () => {
      expect(after([-50, 0, 25], -50, 0)).toEqual({ weight: 25, reps: 8 });
      expect(after([0, -50], 0)).toEqual({ weight: -50, reps: 8 });
    });
  });
});

it('a body-weight exercise that cannot have help never gets weight by itself', () => {
  expect(go([s('2026-07-02', [0, 12, 8])], '2026-07-05').sets).toEqual([{ weight: 0, reps: 13 }]);
});
