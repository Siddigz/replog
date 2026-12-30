import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import { AREAS, exercisesFor, FOCUS_AREAS, suggestNext } from './next';
import type { Candidate, DoneExercise, Focus, NextInput, NextPick } from './next';
import type { LocalDate, Muscle } from './types';

const today = '2026-07-10';
const ago = (days: number): LocalDate => addDays(today, -days);
const did = (exerciseId: string, ...days: number[]): DoneExercise[] => days.map((n) => ({ exerciseId, date: ago(n), sets: 3 }));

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
  all: list, available: list, added: new Set(), fresh: [], done: [], current: [], workouts: 0, today, ...input,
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
    const done = (days: number) => [...did('curl', 6), ...did('pushdown', 5), ...did('squat', 5), ...did(FLAT, 4), ...did('row', days)];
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

  it('comes first when it is due: a big one after a week, another after 12 days', () => {
    // Lower back rests 10 days and is trained less often, so by its score alone it would never come.
    const often = [...did('squat', 5, 8, 11, 15, 17), ...did(BENCH, 6, 9, 12, 16), ...did('row', 6, 9, 12, 16)];
    const picked = (...days: number[]) => targets(run({ done: [...often, ...did('extension', ...days)] }));
    expect(picked(12, 26)).toContain('lower back');
    expect(picked(11, 26)).not.toContain('lower back');
    // Something tried once does not keep coming back.
    expect(picked(12)).not.toContain('lower back');

    const press = (days: number) => targets(run({ done: [...often, ...did(PRESS, days, 20)] }));
    expect(press(7)).toContain('shoulders');
    expect(press(6)).not.toContain('shoulders');
  });

  it('is not one trained yesterday while another has something', () => {
    const done = [...did(BENCH, 1, 3, 5), ...did(FLAT, 7), ...did('neckCurl', 2)];
    expect(targets(run({ done }))).toEqual(['chest', 'chest', 'neck']);
    expect(targets(run({ done: [...done, ...did('shrug', 2), ...did('wrist', 2)] }))).toEqual(['forearms', 'traps', 'neck']);
  });

  it('settles a tie in a fixed order', () => {
    expect(targets(run({ done: ['shrug', 'neckCurl', 'extension', 'abductor'].flatMap((id) => did(id, 5)) }))).toEqual(['lower back', 'traps', 'abductors']);
    expect(targets(run({ done: [...did('row', 5), ...did(FLAT, 5)] }))).toEqual(['chest', 'back']);
  });

  it('is not one trained today while another has something', () => {
    const done = [...did(BENCH, 3), ...did(FLAT, 4), ...did('curl', 1), ...did('hammer', 2)];
    expect(ids(run({ done, current: [BENCH] }))).toEqual([FLAT, 'hammer', 'curl']);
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
    expect(ids(run({ all, available: all, done, current: ['both'] }))).toEqual(['squat', 'row', 'curl']);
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
    expect(ids(run({ done: [...did('curl', 3, 5, 9), ...did('hammer', 60)] }))[0]).toBe('hammer');
    expect(ids(run({ done: [...did('curl', 3, 5, 9), ...did('hammer', 61)] }))[0]).toBe('curl');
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

  it('flat ones take turns, and are called chest', () => {
    const done = [...did(BENCH, 8), ...did(FLAT, 10), ...did(INCLINE, 4)];
    expect(run({ done })[0]).toEqual({ exerciseId: FLAT, target: 'chest', daysAgo: 4, isNew: false });
  });

  it('shoulders work the same way', () => {
    const next = (done: DoneExercise[]) => run({ done })[0];
    expect(next([...did(PRESS, 5), ...did(RAISE, 6), ...did(REAR, 7)])).toMatchObject({ exerciseId: REAR, target: 'rear shoulders', daysAgo: 7 });
    expect(next([...did(PRESS, 5), ...did(RAISE, 9), ...did(REAR, 7)])).toMatchObject({ exerciseId: RAISE, target: 'side shoulders' });
    expect(next([...did(PRESS, 9), ...did(RAISE, 5), ...did(REAR, 7)])).toMatchObject({ exerciseId: PRESS, target: 'shoulders', daysAgo: 5 });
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

describe('the order shown', () => {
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

  it('counts only the gaps of the focus', () => {
    const done = lacking('calfRaise', 'crunch', RAISE, INCLINE);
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

describe('a first day', () => {
  it('offers the most common ones, not marked', () => {
    expect(run({ fresh: list })).toEqual([
      { exerciseId: BENCH, target: 'chest', daysAgo: null, isNew: false }, { exerciseId: 'pulldown', target: 'back', daysAgo: null, isNew: false },
      { exerciseId: 'squat', target: 'legs', daysAgo: null, isNew: false },
    ]);
  });

  it('goes on like that for the whole workout', () => {
    const picks = run({ fresh: list, current: [BENCH] });
    expect(ids(picks)).toEqual(['pulldown', 'squat', 'curl']);
    expect(picks.some((pick) => pick.isNew)).toBe(false);
  });

  it('keeps to what is at this place', () => {
    expect(ids(run({ available: only('row', 'crunch'), fresh: list }))).toEqual(['row', 'crunch']);
  });

  it.each([
    ['push', [BENCH, PRESS, 'pushdown']], ['pull', ['pulldown', 'row', 'curl']], ['legs', ['squat', 'deadlift', 'calfRaise']],
    ['upper', [BENCH, 'pulldown', PRESS]], ['arms', ['curl', 'pushdown', 'hammer']], ['core', ['crunch', 'plank', 'extension']],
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
