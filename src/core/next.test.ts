import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import { AREAS, exercisesFor, FOCUS_AREAS, suggestNext } from './next';
import type { Candidate, DoneExercise, Focus, NextInput, NextPick } from './next';
import type { LocalDate, Muscle } from './types';

const today = '2026-07-10';
const ago = (days: number): LocalDate => addDays(today, -days);
const did = (exerciseId: string, ...days: number[]): DoneExercise[] => days.map((n) => ({ exerciseId, date: ago(n) }));

let common = 0;
const exercise = (id: string, primary: Muscle[], secondary: Muscle[] = []): Candidate => ({ id, name: id, primary, secondary, common: ++common });

// The parts of the chest and the shoulders go by the ids of the library.
const BENCH = 'Barbell_Bench_Press_-_Medium_Grip';
const FLAT = 'Dumbbell_Bench_Press';
const INCLINE = 'Incline_Dumbbell_Press';
const DECLINE = 'Decline_Barbell_Bench_Press';
const PRESS = 'Dumbbell_Shoulder_Press';
const RAISE = 'Side_Lateral_Raise';
const REAR = 'Face_Pull';

const list: Candidate[] = [
  exercise(BENCH, ['chest'], ['shoulders', 'triceps']), exercise('pulldown', ['lats'], ['biceps']), exercise('squat', ['quadriceps'], ['glutes']),
  exercise(FLAT, ['chest'], ['triceps']), exercise('deadlift', ['glutes', 'hamstrings', 'quadriceps'], ['lower back']),
  exercise('row', ['middle back'], ['biceps', 'lats']), exercise(PRESS, ['shoulders'], ['triceps']), exercise(INCLINE, ['chest']),
  exercise('curl', ['biceps']), exercise('pushdown', ['triceps']), exercise(RAISE, ['shoulders']), exercise('legCurl', ['hamstrings']),
  exercise('hammer', ['biceps']), exercise('calfRaise', ['calves']), exercise(REAR, ['shoulders']), exercise('crunch', ['abdominals']),
  exercise('plank', ['abdominals']), exercise('dip', ['triceps']), exercise('extension', ['lower back']), exercise('shrug', ['traps']),
  exercise('wrist', ['forearms']), exercise('abductor', ['abductors']), exercise('neckCurl', ['neck']), exercise(DECLINE, ['chest']),
];
const only = (...ids: string[]): Candidate[] => ids.map((id) => list.find((one) => one.id === id)!);

const run = (input: Partial<NextInput> = {}): NextPick[] => suggestNext({
  all: list, available: list, unsure: [], added: new Set(), fresh: [], done: [], away: new Set(), current: [], workouts: 0, started: today, today, ...input,
});
const ids = (picks: NextPick[]): string[] => picks.map((pick) => pick.exerciseId);
const targets = (picks: NextPick[]): string[] => picks.map((pick) => pick.target);
/** The New one, when there may be one. */
const fresh = (input: Partial<NextInput> = {}): NextPick | undefined => {
  const picks = run({ fresh: list, ...input });
  const found = picks.filter((pick) => pick.isNew);
  expect(found.length).toBeLessThanOrEqual(1);
  if (found[0]) expect(picks.at(-1)).toBe(found[0]);
  return found[0];
};
/** Trains every area and part that can be missing, all equally long ago. */
const everything = (days = 5) => [BENCH, INCLINE, 'pulldown', 'squat', PRESS, RAISE, REAR, 'curl', 'pushdown', 'crunch', 'calfRaise'].flatMap((id) => did(id, days));

describe('what is offered', () => {
  it('is only what was done or added, and is at this place', () => {
    expect(ids(run({ done: did('curl', 5) }))).toEqual(['curl']);
    expect(ids(run({ done: did('curl', 5), added: new Set(['calfRaise']) }))).toEqual(['curl', 'calfRaise']);
    expect(ids(run({ done: [...did('curl', 5), ...did('squat', 5)], available: only('curl', 'crunch') }))).toEqual(['curl']);
    expect(run({ done: did('curl', 5), available: [] })).toEqual([]);
  });

  it('is nothing done today or in this workout', () => {
    const done = [...did(BENCH, 5), ...did('curl', 0)];
    expect(ids(run({ done }))).toEqual([BENCH]);
    expect(run({ done, current: [BENCH] })).toEqual([]);
  });

  it('is at most three', () => {
    expect(run({ done: everything() })).toHaveLength(3);
  });

  it('ignores what is no longer known', () => {
    expect(ids(run({ done: [...did('gone', 1), ...did('curl', 5)] }))).toEqual(['curl']);
  });

  it('does not change its inputs', () => {
    const input = { done: everything(), available: [...list], current: ['curl'], fresh: [...list] };
    const before = structuredClone(input);
    run(input);
    expect(input).toEqual(before);
  });
});

describe('the area', () => {
  it('goes by the days since it was mainly trained, for how long it usually rests', () => {
    // 5 of 4 days, 5 of 6 and 5 of 8.
    expect(targets(run({ done: [...did('crunch', 5), ...did('curl', 5), ...did('row', 5)] }))).toEqual(['back', 'biceps', 'abdominals']);
    // 3 of 4 days against 6 of 5.
    expect(targets(run({ done: [...did(FLAT, 3), ...did('squat', 6), ...did('row', 1), ...did('curl', 1)] })).slice(0, 2)).toEqual(['legs', 'chest']);
  });

  it('counts at most 14 days, and more often trained ones first after a long break', () => {
    const done = [...did(FLAT, 200, 202), ...did('pulldown', 90, 92, 94, 96), ...did('squat', 100)];
    // Shares of 2, 4 and 1 of 7 workouts.
    expect(targets(run({ done }))).toEqual(['back', 'chest', 'legs']);
    expect(run({ done })[0].daysAgo).toBe(90);
  });

  it('comes later when it was trained a little today or yesterday', () => {
    const done = (days: number) => [...did('curl', 5), ...did('pushdown', 4), ...did('squat', 5), ...did(FLAT, 4), ...did('row', days)];
    const picked = (days: number) => targets(run({ done: done(days), available: only('curl', 'pushdown', 'squat', FLAT) }));
    expect(picked(2)).toEqual(['chest', 'legs', 'biceps']);
    expect(picked(1)).toEqual(['chest', 'legs', 'triceps']);
  });

  it('comes first when it is in more of the last 20 workouts', () => {
    const done = [...did('dip', 30, 32, 34), ...did('curl', 36)];
    const picked = (more: DoneExercise[]) => targets(run({ done: [...done, ...more], available: only('curl', 'dip') }));
    expect(picked([])).toEqual(['triceps', 'biceps']);
    // After 20 other workouts neither was in the last 20.
    expect(picked(did('squat', ...Array.from({ length: 20 }, (_, i) => i + 1)))).toEqual(['biceps', 'triceps']);
  });

  it('past its usual gap comes before the others: an arm before a big one that was trained lately', () => {
    const often = [...did('squat', 2, 4), ...did(BENCH, 2, 4), ...did('row', 2, 4), ...did(PRESS, 2, 4)];
    const picked = (...days: number[]) => targets(run({ done: [...often, ...did('curl', ...days)] }));
    expect(picked(6, 12)).toContain('biceps');
    expect(picked(5, 12)).not.toContain('biceps');
    // One that everybody should train also after a single time, so that a New one becomes an ordinary one.
    expect(picked(6)).toContain('biceps');
    const top = (...days: number[]) => run({ done: [...often, ...did('curl', 2), ...did('neckCurl', ...days)], current: [BENCH, 'squat', 'row', PRESS] })[0].exerciseId;
    expect(top(10, 20)).toBe('neckCurl');
    // Something else tried once does not keep coming back.
    expect(top(10)).not.toBe('neckCurl');
  });

  it('is not one trained yesterday while another has something', () => {
    const done = [...did(BENCH, 1, 3, 5), ...did(FLAT, 7), ...did('squat', 2)];
    expect(targets(run({ done }))).toEqual(['legs', 'chest', 'chest']);
    expect(targets(run({ done: [...done, ...did('curl', 2), ...did('dip', 2)] }))).toEqual(['legs', 'biceps', 'triceps']);
  });

  it('settles a tie in a fixed order', () => {
    expect(targets(run({ done: ['shrug', 'neckCurl', 'extension', 'abductor'].flatMap((id) => did(id, 5)) }))).toEqual(['lower back', 'traps', 'abductors']);
    expect(targets(run({ done: [...did('row', 5), ...did(FLAT, 5)] }))).toEqual(['chest', 'back']);
  });

  it('is not one trained today while another has something', () => {
    const done = [...did(BENCH, 3), ...did(FLAT, 4), ...did('curl', 1), ...did('hammer', 2)];
    expect(ids(run({ done, current: [BENCH] }))).toEqual(['hammer', 'curl', FLAT]);
    const many = [...done, ...did('squat', 1), ...did('row', 1)];
    expect(ids(run({ done: many, current: [BENCH] }))).not.toContain(FLAT);
  });

  it('of an exercise that mainly trains two is not offered beside it', () => {
    const both = exercise('both', ['chest', 'lats']);
    const all = [both, ...list];
    const done = [...did('both', 9), ...did('row', 8), ...did('curl', 2), ...did('squat', 2)];
    const picks = run({ all, available: all, done });
    expect(ids(picks)).toEqual(['both', 'squat', 'curl']);
    // Once done, both count as trained today.
    expect(ids(run({ all, available: all, done, current: ['both'] }))).toEqual(['squat', 'curl', 'row']);
  });

  it('takes a workout dated after today as today', () => {
    const done = [...did(BENCH, -1), ...did(FLAT, 3)];
    expect(run({ done })).toEqual([{ exerciseId: FLAT, target: 'chest', daysAgo: 0, isNew: false }]);
  });
});

describe('the exercise', () => {
  it('is for the muscle that rested longest and has one', () => {
    const done = [...did('pulldown', 5), ...did('row', 8), ...did('squat', 6), ...did('legCurl', 4)];
    expect(ids(run({ done }))).toEqual(['row', 'squat', 'pulldown']);
    expect(ids(run({ done, available: only('pulldown', 'legCurl') }))).toEqual(['pulldown', 'legCurl']);
  });

  it('takes turns with others done in the last 60 days', () => {
    expect(ids(run({ done: [...did('curl', 3, 5, 9), ...did('hammer', 7)] }))[0]).toBe('hammer');
    expect(ids(run({ done: [...did('curl', 3, 5), ...did('hammer', 60)] }))[0]).toBe('hammer');
    expect(ids(run({ done: [...did('curl', 3, 5), ...did('hammer', 61)] }))[0]).toBe('curl');
  });

  it('is the one done on most days when none was done lately', () => {
    expect(ids(run({ done: [...did('curl', 70), ...did('hammer', 80, 90)] }))[0]).toBe('hammer');
  });

  it('is one that was added only when none was done', () => {
    const added = new Set(['curl', 'crunch']);
    expect(ids(run({ done: did('hammer', 300), added }))).toEqual(['hammer', 'curl', 'crunch']);
  });
});

describe('the parts of the chest and the shoulders', () => {
  it('three days of flat bench lead to an incline exercise when chest is due', () => {
    const done = [...did(BENCH, 4, 7, 10), ...did(INCLINE, 12)];
    expect(run({ done })[0]).toEqual({ exerciseId: INCLINE, target: 'upper chest', daysAgo: 12, isNew: false });
  });

  it('flat ones take turns', () => {
    const done = [...did(BENCH, 8), ...did(FLAT, 10), ...did(INCLINE, 4)];
    expect(run({ done })[0]).toEqual({ exerciseId: FLAT, target: 'middle chest', daysAgo: 8, isNew: false });
  });

  it('shoulders work the same way', () => {
    const next = (done: DoneExercise[]) => run({ done })[0];
    expect(next([...did(PRESS, 5), ...did(RAISE, 6), ...did(REAR, 7)])).toMatchObject({ exerciseId: REAR, target: 'rear shoulders', daysAgo: 7 });
    expect(next([...did(PRESS, 5), ...did(RAISE, 9), ...did(REAR, 7)])).toMatchObject({ exerciseId: RAISE, target: 'side shoulders' });
    expect(next([...did(PRESS, 9), ...did(RAISE, 5), ...did(REAR, 7)])).toMatchObject({ exerciseId: PRESS, target: 'front shoulders', daysAgo: 9 });
  });

  it('an own exercise counts as middle or front', () => {
    const own = [exercise('ownPress', ['chest']), exercise('ownRaise', ['shoulders'])];
    const all = [...own, ...list];
    expect(ids(run({ all, available: all, done: [...did('ownPress', 5), ...did(INCLINE, 4), ...did('ownRaise', 5), ...did(RAISE, 6)] })))
      .toEqual(expect.arrayContaining(['ownPress', RAISE]));
  });

  it('only parts with an exercise here count', () => {
    expect(ids(run({ done: [...did(BENCH, 4), ...did(INCLINE, 12)], available: only(BENCH) }))).toEqual([BENCH]);
  });
});

describe('small muscles, for any day', () => {
  const small = ['crunch', 'calfRaise', 'extension', 'shrug', 'wrist'];
  const isSmall = (id: string) => small.includes(id);
  const big = [BENCH, 'pulldown', 'squat', PRESS];
  const history = [...big, 'curl', 'pushdown', ...small].flatMap((id) => did(id, 12, 24));

  it('come only after two exercises, one at a time, below the others', () => {
    for (const current of [[], [BENCH]]) expect(ids(run({ done: history, current })).some(isSmall)).toBe(false);
    // Forearms rested far longer than the back for what is usual, but the back comes first.
    expect(ids(run({ done: [...did('wrist', 67, 70), ...did('pulldown', 6, 9), ...did(BENCH, 3, 6), ...did('curl', 3, 6)] }))[0]).toBe('pulldown');
    const lately = [...big, 'curl', 'pushdown'].flatMap((id) => did(id, 3, 8));
    for (const current of [[BENCH, 'squat'], [BENCH, 'squat', 'pulldown']]) {
      const picks = ids(run({ done: [...lately, ...small.flatMap((id) => did(id, 12, 24))], current }));
      expect(picks.filter(isSmall)).toHaveLength(1);
      expect(isSmall(picks[2])).toBe(true);
    }
  });

  it('are one of the three, also with more exercises for the same muscle', () => {
    const done = [...did('crunch', 12, 24), ...did('plank', 13, 25), ...did('curl', 3), ...did(FLAT, 5)];
    expect(ids(run({ done, current: [BENCH, 'squat'] }))).toEqual(['curl', 'plank', FLAT]);
  });

  it('come on top after four exercises, when past their gap and no big one is', () => {
    const history = [...[...big, ...small].flatMap((id) => did(id, 12, 24)), ...did('curl', 5, 9), ...did('pushdown', 5, 9)];
    const [top, ...others] = ids(run({ done: history, current: big }));
    expect(isSmall(top)).toBe(true);
    expect(others).toEqual(['curl', 'pushdown']);
    // Shoulders are still past their gap.
    expect(ids(run({ done: history, current: [BENCH, 'pulldown', 'squat', 'curl'] }))[0]).toBe(PRESS);
    expect(isSmall(ids(run({ done: history, current: [BENCH, 'pulldown', 'squat', 'curl'], available: list.filter(({ id }) => ![PRESS, RAISE, REAR].includes(id)) }))[0])).toBe(true);
    const lately = [...big.flatMap((id) => did(id, 12, 24)), ...did('curl', 5, 9), ...did('pushdown', 5, 9)];
    expect(isSmall(ids(run({ done: [...lately, ...did('crunch', 7, 14)], current: big }))[0])).toBe(false);
    expect(isSmall(ids(run({ done: [...lately, ...did('crunch', 8, 16)], current: big }))[0])).toBe(true);
  });

  it('let an arm go first that is further past its gap, and come first only once', () => {
    const lately = big.flatMap((id) => did(id, 7, 14));
    const top = (arm: number, crunch: number, current = big) => ids(run({
      done: [...lately, ...did('curl', arm, arm + 7), ...did('crunch', crunch, crunch + 7), ...did('calfRaise', 12, 24)], current,
    }))[0];
    expect(top(14, 14)).toBe('curl');
    expect(top(7, 14)).toBe('crunch');
    expect(top(3, 14, [...big, 'crunch'])).toBe('curl');
  });

  it('fill what would stay empty, last', () => {
    expect(ids(run({ done: [...did(BENCH, 1), ...did('crunch', 5)] }))).toEqual([BENCH, 'crunch']);
  });

  it('are not limited by a focus', () => {
    expect(ids(run({ done: history, focus: 'core' }))).toEqual(['crunch', 'extension']);
    expect(ids(run({ done: history, focus: 'arms' }))).toEqual(['curl', 'pushdown', 'wrist']);
  });
});

describe('a day for some muscles', () => {
  const more = [
    ...list, exercise('legPress', ['quadriceps']), exercise('romanian', ['hamstrings']), exercise('adductor', ['adductors']), exercise('pullUp', ['lats']), exercise('cableRow', ['middle back']),
  ];
  const day = (focus: Focus, current: string[], days = 3) => {
    const done = more.flatMap(({ id }) => (id === 'deadlift' ? [] : did(id, days, days + 7)));
    return ids(run({ all: more, available: more, done, focus, current }));
  };
  /** Always takes the first. */
  const taken = (focus: Focus, count: number, days?: number) => {
    const current: string[] = [];
    while (current.length < count) current.push(day(focus, current, days)[0]);
    return current;
  };

  it('has two exercises for each big muscle before any small one, however long ago they were trained', () => {
    for (const days of [1, 3, 8]) {
      expect(day('legs', [], days)).toEqual(['squat', 'legCurl', 'legPress']);
      expect(day('legs', ['squat', 'legCurl'], days)).toEqual(['legPress', 'romanian', 'calfRaise']);
    }
    expect(taken('legs', 5)).toEqual(['squat', 'legCurl', 'legPress', 'romanian', 'calfRaise']);
    expect(taken('pull', 5)).toEqual(['pulldown', 'row', 'pullUp', 'cableRow', 'curl']);
    expect(day('pull', ['pulldown', 'row'])).toEqual(['pullUp', 'cableRow', 'curl']);
  });

  it('has a second one for the chest and the shoulders before the triceps, and no third', () => {
    const push = taken('push', 6);
    expect(push.slice(0, 4).filter((id) => [BENCH, FLAT, INCLINE, DECLINE].includes(id))).toHaveLength(2);
    expect(push.slice(0, 4).filter((id) => [PRESS, RAISE, REAR].includes(id))).toHaveLength(2);
    expect(push[4]).toBe('pushdown');
  });

  it('has an arm after four, when it is past its gap', () => {
    const upper = taken('upper', 6, 8);
    expect(upper.slice(0, 4)).toEqual([BENCH, 'pulldown', 'row', PRESS]);
    expect(upper.slice(4)).toEqual(['curl', 'pushdown']);
    expect(day('full', [], 3)).toEqual([BENCH, 'pulldown', 'squat']);
  });

  it('has an arm before a small one that is further past its gap, once a workout', () => {
    const lately = more.flatMap(({ id }) => did(id, ...(['shrug', 'wrist'].includes(id) ? [20, 27] : [3, 10])));
    const pull = ['pulldown', 'row', 'pullUp', 'cableRow'];
    const next = (current: string[], available = more) => ids(run({ all: more, available, done: lately, focus: 'pull', current }))[0];
    expect(['curl', 'hammer']).toContain(next(pull));
    expect(['shrug', 'wrist']).toContain(next([...pull, 'curl']));
    expect(['shrug', 'wrist']).toContain(next(pull, more.filter(({ primary }) => !primary.includes('biceps'))));
  });

  it('for push does not open with the rear shoulders while there is another one for the chest or the shoulders', () => {
    const done = [...did(BENCH, 4, 8), ...did(PRESS, 6, 9), ...did(REAR, 12, 15), ...did('pushdown', 5, 9)];
    const push = (current: string[], available = list) => ids(run({ done, available, focus: 'push', current }));
    expect(push([])).toEqual([BENCH, REAR, PRESS]);
    expect(push([BENCH])[0]).toBe(REAR);
    expect(push([], only(REAR, 'pushdown'))).toEqual([REAR, 'pushdown']);
    expect(ids(run({ done, focus: 'upper' }))[0]).toBe(REAR);
  });

  it('does not begin with a muscle only tried long ago', () => {
    const done = [...did('squat', 3, 6), ...did('legCurl', 200), ...did('pulldown', 2, 5), ...did('row', 200), ...did('calfRaise', 3, 9)];
    expect(ids(run({ done, focus: 'legs' }))[0]).toBe('squat');
    expect(ids(run({ done, focus: 'legs', current: ['squat'] }))).toEqual(['legCurl', 'calfRaise']);
    for (const focus of ['pull', 'upper'] as const) expect(ids(run({ done, focus }))).toEqual(['pulldown', 'row']);
    expect(ids(run({ done: did('row', 200), focus: 'pull' }))).toEqual(['row']);
  });
});

describe('what is passed over', () => {
  /** Workouts every third day, each with what `does` gives for its number. The last one was three days ago. */
  const workouts = (count: number, does: (n: number) => string[]) => Array.from({ length: count }, (_, n) => does(n).flatMap((id) => did(id, 3 * (count - n)))).flat();
  const usual = [BENCH, 'row', 'squat', 'curl', 'pushdown'];

  it('steps back after three workouts for the others of its area', () => {
    const early = [...did(REAR, 80, 83), ...did(RAISE, 79, 82), ...did(PRESS, 78, 81)];
    const shoulders = (count: number) => run({ done: [...early, ...workouts(count, (n) => [n % 2 ? PRESS : RAISE, ...usual])], focus: 'push' })
      .filter(({ exerciseId }) => [REAR, RAISE, PRESS].includes(exerciseId));
    expect(shoulders(2)[0]).toMatchObject({ exerciseId: REAR, target: 'rear shoulders' });
    for (const count of [5, 6, 12, 25]) expect([RAISE, PRESS], String(count)).toContain(shoulders(count)[0].exerciseId);
  });

  it('comes back first once it was done', () => {
    const early = [...did(REAR, 80, 83), ...did(RAISE, 79, 82), ...did(PRESS, 78, 81)];
    const done = [...early, ...workouts(9, (n) => [n === 6 ? REAR : n % 2 ? PRESS : RAISE])];
    expect(run({ done, focus: 'upper' })[0].exerciseId).toBe(REAR);
  });

  it('of an area that they leave out gives way to the others there, and does not hold back small ones', () => {
    const early = ['squat', 'legCurl', 'deadlift', 'calfRaise'].flatMap((id) => did(id, 200, 203));
    const others = [BENCH, 'row', PRESS, 'curl', 'pushdown'];
    const seen = new Set<string>();
    for (let count = 12; count < 40; count += 1) {
      const done = [...early, ...workouts(count, (n) => [...others, ...((count - n) % 4 === 0 ? ['crunch'] : [])])];
      const legs = run({ done }).filter(({ exerciseId }) => ['squat', 'legCurl', 'deadlift'].includes(exerciseId));
      seen.add(legs[0].exerciseId);
      expect(run({ done, current: [BENCH, 'row', PRESS, 'curl'] })[0].exerciseId).toMatch(/^(crunch|calfRaise)$/);
    }
    expect([...seen].sort()).toEqual(['deadlift', 'legCurl', 'squat']);
  });

  it('is not what waits for its day of the week', () => {
    // One area a day, each once a week.
    const split = [[BENCH, FLAT], ['pulldown', 'row'], ['squat', 'legCurl'], [PRESS, RAISE], ['curl', 'dip']];
    const done = Array.from({ length: 6 }, (_, week) => split.flatMap((day, i) => did(day[week % 2], 7 * (week + 1) - i))).flat();
    const [chest] = run({ done, focus: 'push' });
    expect(chest).toMatchObject({ exerciseId: FLAT });
  });

  it('also counts for one that was put on the list and never done', () => {
    const done = workouts(6, (n) => [n % 2 ? BENCH : FLAT]);
    expect(run({ done, added: new Set([INCLINE]) })[0].exerciseId).not.toBe(INCLINE);
    expect(run({ done: done.slice(-2), added: new Set([INCLINE]) })[0].exerciseId).toBe(INCLINE);
  });
});

describe('something left to do', () => {
  it('is one of the library when nothing they do is left, also after a new one', () => {
    const done = did('crunch', 5);
    const input = { done, fresh: list, focus: 'core' as const };
    expect(ids(run(input))).toEqual(['crunch']);
    expect(run({ ...input, current: ['crunch'] })).toEqual([{ exerciseId: 'extension', target: 'lower back', daysAgo: null, isNew: true }]);
    expect(ids(run({ ...input, current: ['crunch', 'extension'] }))).toEqual(['plank']);
    expect(ids(run({ ...input, available: [], fresh: only('plank') }))).toEqual(['plank']);
    // At Home there is no library.
    expect(run({ ...input, fresh: [], current: ['crunch'] })).toEqual([]);
  });

  it('is a first day when all they did is kept away from here', () => {
    const input = { done: did('wrist', 5), away: new Set(['wrist']), available: list.filter(({ id }) => id !== 'wrist'), fresh: list.filter(({ id }) => id !== 'wrist') };
    expect(ids(run(input))).toEqual([BENCH, 'pulldown', 'squat']);
    expect(run(input).some(({ isNew }) => isNew)).toBe(false);
  });

  it('counts what is kept away as missing here', () => {
    const done = [...everything(3), ...did('crunch', 5)];
    expect(fresh({ done, away: new Set(['crunch']), fresh: list.filter(({ id }) => id !== 'crunch') })).toMatchObject({ exerciseId: 'plank', target: 'abdominals' });
  });
});

describe('something tried once long ago', () => {
  const legs = did('squat', 3, 6);

  it('does not lead, unless it was done on two days or in the last 60', () => {
    const next = (...days: number[]) => run({ done: [...legs, ...did('deadlift', ...days)] })[0];
    // The deadlift is the only one for the hamstrings.
    expect(next(200).exerciseId).toBe('squat');
    expect(next(60)).toEqual({ exerciseId: 'deadlift', target: 'hamstrings', daysAgo: 60, isNew: false });
    expect(next(200, 203)).toEqual({ exerciseId: 'deadlift', target: 'hamstrings', daysAgo: 200, isNew: false });
  });

  it('also a part, except the upper chest and the side and rear shoulders', () => {
    const chest = [...did(BENCH, 4), ...did(INCLINE, 5)];
    expect(ids(run({ done: [...chest, ...did(DECLINE, 200)] }))[0]).toBe(INCLINE);
    expect(ids(run({ done: [...chest, ...did(DECLINE, 200, 210)] }))[0]).toBe(DECLINE);
    expect(ids(run({ done: [...did(BENCH, 4, 7), ...did(INCLINE, 200)] }))[0]).toBe(INCLINE);
    for (const id of [RAISE, REAR]) expect(ids(run({ done: [...did(PRESS, 5, 8), ...did(id, 200)] }))[0]).toBe(id);
  });

  it('is still there when nothing else is', () => {
    expect(ids(run({ done: did('deadlift', 200) }))).toEqual(['deadlift']);
  });
});

describe('what was done without saying where', () => {
  const machine = exercise('machinePress', ['chest']);
  const all = [...list, machine];

  it('is offered also when this place is not known to have it', () => {
    const input = { all, unsure: [machine], done: did('machinePress', 5) };
    expect(ids(run(input))).toEqual(['machinePress']);
    expect(ids(run({ ...input, unsure: [] }))).toEqual([]);
  });

  it('comes after what is known to be here, for the same muscle and part', () => {
    const done = [...did('machinePress', 9), ...did(FLAT, 4)];
    expect(ids(run({ all, unsure: [machine], done }))).toEqual([FLAT, 'machinePress']);
    // Unless that was not done for long, or is for another part.
    expect(ids(run({ all, unsure: [machine], done: [...did('machinePress', 9), ...did(FLAT, 61)] }))[0]).toBe('machinePress');
    expect(ids(run({ all, unsure: [machine], done: [...did('machinePress', 9), ...did(INCLINE, 4)] }))[0]).toBe('machinePress');
  });
});

describe('the order shown', () => {
  it('is what rested, then what was trained yesterday, then what was today', () => {
    const done = [...did(BENCH, 1, 4, 7), ...did(FLAT, 9), ...did('squat', 3), ...did('curl', 2), ...did('row', 1)];
    expect(targets(run({ done }))).toEqual(['legs', 'biceps', 'chest']);
    expect(ids(run({ done, current: ['squat', 'curl', 'row'] }))).toEqual([FLAT, BENCH]);
    expect(ids(run({ done: [...done, ...did('pulldown', 8)], current: ['squat', 'curl', BENCH] }))).toEqual(['pulldown', 'row', FLAT]);
  });

  it('is chest, back, legs and shoulders, then arms, then the others, each by score', () => {
    const done = [...did('crunch', 14), ...did('curl', 12), ...did('squat', 5), ...did('row', 2)];
    expect(targets(run({ done, available: only('crunch', 'curl', 'squat') }))).toEqual(['legs', 'biceps', 'abdominals']);
    expect(targets(run({ done: [...did('squat', 6), ...did('row', 6), ...did('crunch', 14)] }))).toEqual(['back', 'legs', 'abdominals']);
  });
});

describe('New', () => {
  const lacking = (...left: string[]) => everything().filter(({ exerciseId }) => !left.includes(exerciseId));

  it('is the last of three, the most common one for what nothing they do trains', () => {
    const picks = run({ fresh: list, done: lacking('calfRaise') });
    expect(picks).toHaveLength(3);
    expect(picks[2]).toEqual({ exerciseId: 'calfRaise', target: 'calves', daysAgo: null, isNew: true });
    expect(picks.filter((pick) => pick.isNew)).toHaveLength(1);
  });

  it('is not there without a gap, or when the place takes none', () => {
    expect(fresh({ done: everything() })).toBeUndefined();
    expect(run({ done: everything() })).toHaveLength(3);
    expect(fresh({ done: lacking('calfRaise'), fresh: [] })).toBeUndefined();
    expect(fresh({ done: lacking('calfRaise'), added: new Set(['calfRaise']) })).toBeUndefined();
  });

  it.each([[INCLINE, 'upper chest'], [RAISE, 'side shoulders'], [REAR, 'rear shoulders']])('also covers a part: %s', (id, target) => {
    expect(fresh({ done: lacking(id) })).toMatchObject({ exerciseId: id, target });
  });

  it('three days of flat bench without any incline lead to one', () => {
    expect(fresh({ done: [...lacking(BENCH, INCLINE), ...did(BENCH, 4, 6, 8)] })).toMatchObject({ exerciseId: INCLINE });
  });

  it('covers a part also when the rest of its area was only added', () => {
    const input = { done: lacking(BENCH, INCLINE), added: new Set([BENCH]) };
    expect(fresh(input)).toMatchObject({ exerciseId: INCLINE, target: 'upper chest' });
  });

  it('does not miss the front shoulders, the lower chest or small muscles', () => {
    expect(fresh({ done: [...lacking(PRESS)] })).toBeUndefined();
  });

  it('may be something this place is not known to have, and prefers what it has only between equally common ones', () => {
    const [first, second] = [exercise('a', ['calves']), exercise('b', ['calves'])];
    const all = list.filter(({ id }) => id !== 'calfRaise');
    const done = lacking('calfRaise');
    const pick = (a: Candidate, b: Candidate, here: Candidate[]) => fresh({ all: [...all, a, b], fresh: [...all, a, b], available: [...all, ...here], done })?.exerciseId;
    expect(pick(first, second, [])).toBe('a');
    expect(pick(first, second, [second])).toBe('a');
    expect(pick(first, { ...second, common: first.common }, [second])).toBe('b');
    // One marked as not here is not in `fresh`.
    expect(fresh({ all: [...all, first, second], fresh: [...all, second], available: all, done })?.exerciseId).toBe('b');
  });

  it('takes turns between the gaps by the number of workouts, muscles before parts', () => {
    const done = lacking('calfRaise', 'crunch', RAISE);
    const turn = (workouts: number) => fresh({ done, workouts })?.target;
    expect([0, 1, 2, 3].map(turn)).toEqual(['abdominals', 'calves', 'side shoulders', 'abdominals']);
  });

  it('stays the same during a workout until a new one was done', () => {
    const done = lacking('calfRaise', 'crunch', RAISE);
    const input = { done, workouts: 4 };
    expect(fresh(input)?.target).toBe('calves');
    expect(fresh({ ...input, current: ['curl', BENCH] })?.target).toBe('calves');
    // Whichever gap it was for.
    for (const id of ['calfRaise', 'plank', RAISE]) {
      expect(fresh({ ...input, current: [id] })).toBeUndefined();
      expect(run({ ...input, fresh: list, current: [id] })).toHaveLength(3);
    }
  });

  it('done after it was put on the list still was the new one of this workout', () => {
    const input = { done: lacking('calfRaise', 'crunch'), added: new Set(['calfRaise']) };
    expect(fresh(input)?.target).toBe('abdominals');
    expect(fresh({ ...input, current: ['calfRaise'] })).toBeUndefined();
  });

  it('is for the upper chest first when the chest is past its gap', () => {
    const done = lacking('calfRaise', RAISE, INCLINE);
    const turns = (days: number) => [0, 1, 2].map((workouts) => fresh({ done: [...done.filter(({ exerciseId }) => exerciseId !== BENCH), ...did(BENCH, days, 9)], workouts })?.target);
    expect(turns(4)).toEqual(['upper chest', 'upper chest', 'upper chest']);
    expect(turns(3)).toEqual(['calves', 'upper chest', 'side shoulders']);
  });

  it('is not for an area trained yesterday or today while there is another gap', () => {
    const turns = (left: string[], days: number, started = today) => [0, 1, 2].map((workouts) => fresh({
      done: [...lacking(PRESS, ...left), ...did(PRESS, days)], workouts, started,
    })?.target);
    expect(turns(['calfRaise', RAISE], 2)).toEqual(['calves', 'side shoulders', 'calves']);
    for (const days of [1, 0]) expect(turns(['calfRaise', RAISE, REAR], days)).toEqual(['calves', 'calves', 'calves']);
    expect(turns([RAISE, REAR], 1)).toEqual(['side shoulders', 'rear shoulders', 'side shoulders']);
    // Midnight does not change it.
    expect(turns(['calfRaise', RAISE], 2, ago(1))).toEqual(['calves', 'calves', 'calves']);
  });

  it('stays when its area is trained in this workout', () => {
    const input = { done: [...lacking('calfRaise', INCLINE), ...did(BENCH, 9)] };
    expect(fresh(input)?.target).toBe('upper chest');
    expect(fresh({ ...input, current: [BENCH] })?.target).toBe('upper chest');
  });

  it('counts only the gaps of the focus', () => {
    const done = everything(3).filter(({ exerciseId }) => !['calfRaise', 'crunch', RAISE, INCLINE].includes(exerciseId));
    const gap = (focus: Focus) => [0, 1].map((workouts) => fresh({ done, focus, workouts })?.target);
    expect(gap('push')).toEqual(['upper chest', 'side shoulders']);
    expect(gap('legs')).toEqual(['calves', 'calves']);
    expect(gap('core')).toEqual(['abdominals', 'abdominals']);
    expect(gap('pull')).toEqual([undefined, undefined]);
  });

  it('is beside the one or two exercises ever done', () => {
    expect(ids(run({ done: did(BENCH, 3), fresh: list }))).toEqual([BENCH, 'pulldown']);
    expect(ids(run({ done: [...did(BENCH, 3), ...did('curl', 3)], fresh: list, workouts: 1 }))).toEqual([BENCH, 'curl', 'squat']);
  });
});

describe('a muscle group never trained', () => {
  const two = [...did(BENCH, 1), ...did(FLAT, 3), ...did('squat', 1), ...did('pulldown', 1)];

  it('comes before one trained yesterday', () => {
    const picks = run({ fresh: list, done: two });
    expect(picks[0]).toEqual({ exerciseId: PRESS, target: 'shoulders', daysAgo: null, isNew: true });
    expect(picks.slice(1).every(({ daysAgo, isNew }) => daysAgo === 1 && !isNew)).toBe(true);
    // Not a small one or a part instead, whichever has its turn.
    for (let workouts = 1; workouts < 6; workouts++) expect(['shoulders', 'biceps', 'triceps']).toContain(run({ fresh: list, done: two, workouts })[0].target);
  });

  it('comes before one trained today, one after the other in a workout', () => {
    const next = (...current: string[]) => run({ fresh: list, done: two, current })[0].target;
    expect(next(PRESS)).toBe('biceps');
    expect(next(PRESS, 'curl')).toBe('triceps');
    expect(run({ fresh: list, done: two, current: [PRESS, 'curl', 'pushdown'] }).some(({ isNew }) => isNew)).toBe(false);
  });

  it('comes after one that rested', () => {
    const picks = run({ fresh: list, done: [...did(BENCH, 3), ...did('squat', 1)], workouts: 1 });
    expect(picks.map(({ target, isNew }) => [target, isNew])).toEqual([['chest', false], ['shoulders', true], ['legs', false]]);
    expect(targets(run({ fresh: list, done: [...did(BENCH, 3), ...did('squat', 3)] })).at(-1)).toBe('back');
  });

  it('has no say after the first six workouts', () => {
    const first = (workouts: number) => run({ fresh: list, done: two, workouts })[0].isNew;
    expect([0, 5, 6, 7, 100].map(first)).toEqual([true, true, false, false, false]);
    const after = (workouts: number) => run({ fresh: list, done: two, workouts, current: [PRESS] }).some(({ isNew }) => isNew);
    expect([5, 6].map(after)).toEqual([true, false]);
  });

  // The digests are of what was suggested before a muscle group never trained had any say.
  it.each([
    [3, false, '57b542a30d89'], [4, false, 'dac749cffa83'], [5, false, 'c9a0bda28a80'], [3, true, '611111884ffd'], [4, true, 'aa65cf6e9e42'], [5, true, '5e63bdfefb93'],
  ])('changes nothing in 40 weeks without triceps, %i days a week, taking the New one: %s', (days, takesNew, digest) => {
    const usual = [BENCH, INCLINE, 'pulldown', 'row', 'squat', PRESS, RAISE, 'curl', 'legCurl'];
    const done: DoneExercise[] = [];
    const lines: string[] = [];
    let count = 0;
    for (let week = 0; week < 40; week++) {
      for (let weekday = 0; weekday < days; weekday++) {
        const date = addDays('2025-01-06', week * 7 + (days === 3 ? weekday * 2 : weekday));
        const current: string[] = [];
        for (let i = 0; i < 5; i++) {
          const known = usual.filter((id) => !current.includes(id));
          // The first ones are the same whatever is suggested.
          let id: string | undefined = known[count % known.length];
          if (count >= 6) {
            const own = [...new Set([...usual, ...done.map(({ exerciseId }) => exerciseId)])];
            const picks = run({ available: only(...own), fresh: list, done, current, workouts: count, started: date, today: date });
            lines.push(picks.map((pick) => `${pick.exerciseId} ${pick.target} ${pick.daysAgo} ${pick.isNew}`).join('|'));
            id = ((takesNew && picks.find(({ isNew }) => isNew)) || picks.find(({ isNew }) => !isNew))?.exerciseId;
          }
          if (id) current.push(id);
        }
        done.push(...current.map((exerciseId) => ({ exerciseId, date })));
        count++;
      }
    }
    expect(createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 12)).toBe(digest);
  });

  it('is not offered on a day for some muscles after another new one, or at a place without new ones', () => {
    expect(run({ fresh: list, done: two, focus: 'push', current: [RAISE] }).some(({ isNew }) => isNew)).toBe(false);
    expect(run({ done: two }).some(({ isNew }) => isNew)).toBe(false);
  });
});

describe('a first day', () => {
  it('offers the most common ones, not marked', () => {
    expect(run({ fresh: list })).toEqual([
      { exerciseId: BENCH, target: 'chest', daysAgo: null, isNew: false }, { exerciseId: 'pulldown', target: 'back', daysAgo: null, isNew: false },
      { exerciseId: 'squat', target: 'legs', daysAgo: null, isNew: false },
    ]);
  });

  it('goes on like that for the whole workout', () => {
    const picks = run({ fresh: list, current: [BENCH] });
    expect(ids(picks)).toEqual(['pulldown', 'squat', PRESS]);
    expect(picks.some((pick) => pick.isNew)).toBe(false);
  });

  it('keeps to what is at this place', () => {
    expect(ids(run({ available: only('row', 'crunch'), fresh: list }))).toEqual(['row', 'crunch']);
  });

  it.each([
    ['push', [BENCH, PRESS, INCLINE]], ['pull', ['pulldown', 'row', 'curl']], ['legs', ['squat', 'deadlift', 'legCurl']],
    ['upper', [BENCH, 'pulldown', 'row']], ['arms', ['curl', 'pushdown', 'wrist']], ['core', ['crunch', 'plank', 'extension']],
    ['full', [BENCH, 'pulldown', 'squat']],
  ] as const)('has the usual ones for %s', (focus, expected) => {
    expect(ids(run({ focus })).sort()).toEqual([...expected].sort());
  });

  it('comes to small muscles when nothing else is left', () => {
    expect(ids(run({ available: only('neckCurl', 'shrug', 'curl') }))).toEqual(['curl', 'shrug', 'neckCurl']);
  });
});

describe('a focus', () => {
  const all = list.flatMap(({ id }) => did(id, 5));

  it.each(Object.keys(FOCUS_AREAS) as Focus[])('%s keeps to its areas', (focus) => {
    const muscles: readonly Muscle[] = FOCUS_AREAS[focus].flatMap((area) => AREAS[area].muscles);
    for (const done of [[], all, did(BENCH, 5)]) {
      for (const { exerciseId } of run({ done, focus, fresh: list })) {
        expect(list.find(({ id }) => id === exerciseId)!.primary.some((muscle) => muscles.includes(muscle)), exerciseId).toBe(true);
      }
    }
    expect(run({ done: all, focus })).toHaveLength(3);
  });

  it('on Legs has several leg exercises before the small muscles', () => {
    const more = [...list, exercise('hipThrust', ['glutes'], ['hamstrings', 'quadriceps']), exercise('adductor', ['adductors'])];
    const done = ['squat', 'legCurl', 'hipThrust', 'calfRaise', 'abductor', 'adductor'].flatMap((id) => did(id, 12, 24));
    const input = { all: more, available: more, done, focus: 'legs' as const };
    expect(ids(run(input))).toEqual(['squat', 'legCurl', 'hipThrust']);
    // The hip thrust trains the others a little, which does not count between the muscles of the legs.
    expect(ids(run({ ...input, current: ['hipThrust'] }))).toEqual(['squat', 'legCurl', 'calfRaise']);
    expect(targets(run(input))).toEqual(['quadriceps', 'hamstrings', 'glutes']);
  });

  it.each(['pull', 'upper'] as const)('on %s takes the lats and the middle back apart', (focus) => {
    const done = ['pulldown', 'row', 'curl', 'shrug'].flatMap((id) => did(id, 7, 14));
    expect(ids(run({ done, focus }))).toEqual(['pulldown', 'row', 'curl']);
  });

  it('on Legs has no New for one muscle of the legs, but one for the legs', () => {
    const left = (id: string) => everything().filter(({ exerciseId }) => exerciseId !== id);
    expect(fresh({ done: everything(), focus: 'legs' })).toBeUndefined();
    expect(fresh({ done: left('squat'), focus: 'legs' })).toMatchObject({ exerciseId: 'squat', target: 'legs' });
    expect(fresh({ done: left('pulldown'), focus: 'pull' })).toMatchObject({ exerciseId: 'pulldown', target: 'back' });
  });

  it('fills three from two areas, and gives fewer when nothing is left', () => {
    expect(ids(run({ done: all, focus: 'core' }))).toEqual(['crunch', 'extension', 'plank']);
    expect(ids(run({ done: all, focus: 'core', available: only('crunch', 'extension') }))).toEqual(['crunch', 'extension']);
    expect(run({ done: did(BENCH, 5), focus: 'core' })).toEqual([]);
  });

  it('goes on with a trained area when the others have nothing left', () => {
    expect(ids(run({ done: all, focus: 'push', current: [BENCH, PRESS, RAISE, REAR, 'pushdown', 'dip'] }))).toEqual([INCLINE, DECLINE, FLAT]);
  });
});

describe('exercisesFor', () => {
  const [bench, dip, press] = only(BENCH, 'dip', PRESS);

  it('lists a secondary muscle under little, in the order of the list', () => {
    expect(exercisesFor('triceps', [press, dip, bench])).toEqual({ main: [dip], little: [press, bench] });
  });

  it('puts an exercise listing the muscle as both in main only', () => {
    const both = exercise('both', ['chest'], ['chest']);
    expect(exercisesFor('chest', [both])).toEqual({ main: [both], little: [] });
  });
});

describe('more than three', () => {
  const inputs: Partial<NextInput>[] = [
    { done: everything() }, { done: everything(), focus: 'push' }, { done: everything(1), focus: 'legs' }, { done: everything(), current: ['curl', 'squat'] },
    { done: [...everything(), ...did('legCurl', 9), ...did('row', 1)], current: ['curl', 'squat', BENCH, 'pulldown'] },
    { done: did(BENCH, 1), fresh: list }, { done: [...did('row', 5), ...did('squat', 9), ...did(BENCH, 6)], fresh: list, workouts: 20 },
    { done: did('row', 1), fresh: list, workouts: 2 }, { fresh: list }, { done: everything(), focus: 'push', current: [RAISE] },
  ];

  it('leaves the first three as they are, and goes on without repeating one', () => {
    for (const input of inputs) {
      const three = run(input);
      const all = run({ ...input, more: 100 });
      expect(all.slice(0, three.length)).toEqual(three);
      expect(new Set(ids(all)).size).toBe(all.length);
    }
  });

  it('gives no more than were asked for, and in the end everything they do', () => {
    const done = everything();
    expect(run({ done, more: 2 })).toHaveLength(5);
    expect(run({ done, more: 2 })).toEqual(run({ done, more: 100 }).slice(0, 5));
    expect(ids(run({ done, more: 100 })).sort()).toEqual([...new Set(done.map(({ exerciseId }) => exerciseId))].sort());
  });

  it('goes on with another area before a second one for the same, and stays with the focus', () => {
    const done = [FLAT, BENCH, 'row', 'squat', PRESS, 'curl'].flatMap((id) => did(id, 6));
    expect(targets(run({ done, more: 3 }))).toEqual(['chest', 'back', 'legs', 'shoulders', 'biceps', 'chest']);
    expect(ids(run({ done, focus: 'push', more: 100 })).sort()).toEqual([FLAT, BENCH, PRESS].sort());
  });

  it('has the New one where it was, and no other one after it', () => {
    const done = ['row', 'squat', 'curl', 'crunch'].flatMap((id) => did(id, 6));
    const all = run({ done, fresh: list, workouts: 20, more: 100 });
    expect(all.map(({ isNew }) => isNew)).toEqual([false, false, true, false, false]);
  });
});

describe('the sets of this week', () => {
  const sets = (exerciseId: string, count: number, ...days: number[]) => did(exerciseId, ...days).map((one) => ({ ...one, sets: count }));
  /** Each of them on these days and at the same time in the weeks before, with 4 sets. */
  const usual = (...days: [string, number][]) => days.flatMap(([id, day]) => sets(id, 4, day, day + 7, day + 14, day + 21, day + 28));
  const withSets = (done: ReturnType<typeof sets>, more: Partial<NextInput> = {}) => run({ done, sets: done, workouts: 20, ...more });
  const week = usual([BENCH, 5], ['row', 5], ['squat', 5], [PRESS, 5]);

  it('change nothing when they are as usual', () => {
    expect(withSets(week, { more: 10 })).toEqual(run({ done: week, workouts: 20, more: 10 }));
    expect(targets(withSets(week))).toEqual(['chest', 'back', 'legs']);
  });

  it('put an area that had plenty after the others that are due', () => {
    expect(targets(withSets([...week, ...sets(FLAT, 4, 5)], { more: 1 }))).toEqual(['back', 'legs', 'shoulders', 'chest']);
  });

  it('put one that had little before the others of its row, and say so', () => {
    const done = week.filter(({ exerciseId, date }) => !(exerciseId === 'squat' && date === ago(5)));
    const picks = withSets([...done, ...sets('squat', 2, 5)]);
    expect(targets(picks)).toEqual(['legs', 'chest', 'back']);
    expect(picks.map(({ isLittle }) => isLittle)).toEqual([true, undefined, undefined]);
    expect(targets(run({ done, workouts: 20 }))[0]).toBe('legs');
    // First already, so nothing moved it.
    const alone = withSets([...done.filter(({ exerciseId }) => exerciseId === 'squat'), ...week.filter(({ exerciseId }) => exerciseId === 'row')]);
    expect(alone[0]).toMatchObject({ target: 'legs', daysAgo: 12 });
    expect(alone[0].isLittle).toBeUndefined();
  });

  /** Each at its own number of days ago, also in the weeks before, with 4 sets. */
  const apart = (chest: number) => [...usual([BENCH, 4], ['squat', 3], ['row', 2]).filter(({ exerciseId, date }) => !(exerciseId === BENCH && date === ago(4))), ...sets(BENCH, chest, 4)];

  it('put one with plenty behind others that are due, and never behind one that is not', () => {
    expect(targets(withSets(apart(4)))).toEqual(['chest', 'legs', 'back']);
    expect(targets(withSets(apart(6)))).toEqual(['chest', 'legs', 'back']);
    expect(targets(withSets(apart(6), { focus: 'upper' }))[0]).toBe('chest');
    // Shoulders are due as well.
    const more = [...apart(6), ...usual([PRESS, 5])];
    expect(targets(withSets(more, { more: 1 }))).toEqual(['shoulders', 'chest', 'legs', 'back']);
  });

  it('do not hold back one that is not due for having had plenty', () => {
    const done = [...usual([BENCH, 3], ['squat', 3], ['row', 3]), ...sets(FLAT, 8, 3)];
    expect(targets(withSets(done))).toEqual(targets(run({ done, workouts: 20 })));
  });

  it('do not put one that had little first when it is not due', () => {
    const done = [...usual([BENCH, 5], ['row', 5]), ...sets(PRESS, 8, 9, 16, 23, 30), ...sets(RAISE, 1, 2)];
    const picks = withSets(done, { more: 1 });
    expect(targets(picks)[0]).not.toContain('shoulders');
    expect(picks.some(({ isLittle }) => isLittle)).toBe(false);
  });

  it('never put one that was trained yesterday or today first', () => {
    for (const day of [0, 1]) {
      const done = [...usual([BENCH, 5], ['row', 5], [PRESS, 5]), ...sets('squat', 8, 12, 19, 26, 33), ...sets('squat', 1, day)];
      expect(targets(withSets(done, { more: 1 })).slice(0, 3)).not.toContain('legs');
    }
  });

  it('do not put an arm before a big muscle, and hide nothing', () => {
    const done = [...week, ...sets('curl', 6, 12, 19, 26, 33), ...sets(FLAT, 8, 5)];
    const picks = withSets(done, { more: 10 });
    expect(targets(picks).slice(0, 3)).toEqual(['back', 'legs', 'shoulders']);
    expect(ids(picks).sort()).toEqual(ids(run({ done, workouts: 20, more: 10 })).sort());
  });

  it('keep the areas of a chosen kind of day', () => {
    const done = [...week, ...sets(FLAT, 6, 5)];
    expect(targets(run({ done, workouts: 20, focus: 'push' }))).toEqual(['chest', 'shoulders', 'chest']);
    expect(targets(withSets(done, { focus: 'push' }))).toEqual(['shoulders', 'chest', 'chest']);
  });

  it('do not hold back one chest day a week with many sets, also when it comes a day early after a longer one', () => {
    const done: ReturnType<typeof sets> = [];
    const shown: string[][] = [];
    for (let week = 0; week < 16; week++) {
      const day = (weekday: number): LocalDate => addDays('2026-01-05', week * 7 + weekday);
      const isLate = week % 3 === 2;
      const chestDay = day(isLate ? 1 : 0);
      shown.push(targets(run({ done, sets: done, workouts: 20 + week, started: chestDay, today: chestDay })));
      done.push(...[BENCH, INCLINE, FLAT].map((exerciseId) => ({ exerciseId, date: chestDay, sets: isLate ? 8 : 5 })));
      for (const [weekday, own] of [[2, ['row', 'pulldown', 'curl']], [4, ['squat', PRESS, RAISE, 'pushdown']]] as const) {
        done.push(...own.map((exerciseId) => ({ exerciseId, date: day(weekday), sets: 4 })));
      }
    }
    for (const [week, three] of shown.entries()) if (week > 0) expect(three.some((target) => target.includes('chest')), `week ${week}: ${three}`).toBe(true);
  });

  it('hold back an area with plenty for less than six days', () => {
    const at = (day: number) => targets(withSets([...usual(['row', day], ['squat', day], [PRESS, day], [BENCH, day]), ...sets(FLAT, 8, day)]))[0];
    expect([5, 6].map(at)).toEqual(['back', 'chest']);
  });
});
