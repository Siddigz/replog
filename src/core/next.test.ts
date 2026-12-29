import { describe, expect, it } from 'vitest';
import { exercisesFor, MAIN_MUSCLES, suggestNext } from './next';
import type { Candidate, DoneExercise, NextInput, NextPick } from './next';
import type { Muscle } from './types';

const exercise = (
  id: string,
  primary: Muscle[],
  secondary: Muscle[] = [],
  common = 1,
): Candidate => ({ id, name: id, primary, secondary, common });

const bench = exercise('bench', ['chest'], ['triceps', 'shoulders']);
const fly = exercise('fly', ['chest'], [], 2);
const pulldown = exercise('pulldown', ['lats'], ['biceps']);
const squat = exercise('squat', ['quadriceps'], ['glutes']);
const neckCurl = exercise('neckCurl', ['neck']);
const all = [bench, fly, pulldown, squat, neckCurl];

const today = '2026-07-10';
const did = (exerciseId: string, date: string, sets = 3): DoneExercise => ({ exerciseId, date, sets });
const run = (input: { done: DoneExercise[]; available?: Candidate[]; all?: Candidate[] }): NextPick[] =>
  suggestNext({ available: all, all, today, ...input });
const ids = (picks: NextPick[]) => picks.map((pick) => pick.exerciseId);

const done = [did('bench', '2026-07-09'), did('pulldown', '2026-07-04'), did('squat', '2026-07-01')];

describe('suggestNext', () => {
  it('gives a new user the tie order and does not offer the neck', () => {
    expect(ids(run({ done: [] }))).toEqual(['bench', 'pulldown', 'squat']);
  });

  it('puts rested muscles first, with the reason', () => {
    expect(run({ done })[0]).toEqual({ exerciseId: 'squat', muscle: 'quadriceps', daysAgo: 9 });
  });

  it('never repeats an exercise done today', () => {
    expect(ids(run({ done: [did('bench', '2026-07-10')] }))).not.toContain('bench');
  });

  it('prefers what the owner already does', () => {
    expect(ids(run({ done: [did('fly', '2026-06-01')] }))).toContain('fly');
  });

  it('offers only what this gym has, though history elsewhere still counts', () => {
    expect(run({ available: [pulldown], done })).toEqual([
      { exerciseId: 'pulldown', muscle: 'lats', daysAgo: 6 },
    ]);
  });

  it('reports null days for a muscle never trained', () => {
    expect(run({ done: [] })[0].daysAgo).toBeNull();
  });

  it('reports the real days past the 14 day cap', () => {
    expect(run({ available: [squat], done: [did('squat', '2026-06-01')] })[0].daysAgo).toBe(39);
  });

  it('caps the score at 14 days, so older muscles tie and keep the muscle order', () => {
    const picks = run({ done: [did('bench', '2026-06-26'), did('pulldown', '2026-05-01')] });
    expect(ids(picks)).toEqual(['bench', 'pulldown', 'squat']);
  });

  it('counts sets from 6 days ago against a muscle', () => {
    const picks = run({
      available: [bench, pulldown],
      done: [did('bench', '2026-07-04', 1), did('pulldown', '2026-07-04', 0)],
    });
    expect(ids(picks)).toEqual(['pulldown', 'bench']);
  });

  it('does not count sets from 7 days ago', () => {
    const picks = run({
      available: [bench, pulldown],
      done: [did('bench', '2026-07-03', 5), did('pulldown', '2026-07-03', 0)],
    });
    expect(ids(picks)).toEqual(['bench', 'pulldown']);
  });

  it('puts rest before many recent sets', () => {
    const curl = exercise('curl', ['biceps']);
    const list = [bench, curl];
    const history = [did('bench', '2026-07-04', 12), did('curl', '2026-07-09', 3)];
    expect(ids(run({ available: list, all: list, done: history }))).toEqual(['bench', 'curl']);
  });

  it('takes at most 4 off for recent sets', () => {
    // Chest scores 6 - 4 = 2 with any number of sets from 4 up; lats score their days of rest.
    const picked = (sets: number, lastPulldown: string) => ids(run({
      available: [bench, pulldown], done: [did('bench', '2026-07-04', sets), did('pulldown', lastPulldown, 0)],
    }));
    for (const sets of [4, 5, 40]) {
      // At 2 each, the tie goes to chest.
      expect(picked(sets, '2026-07-08')).toEqual(['bench', 'pulldown']);
      expect(picked(sets, '2026-07-07')).toEqual(['pulldown', 'bench']);
    }
    expect(picked(2, '2026-07-07')).toEqual(['bench', 'pulldown']);
  });

  describe('secondary muscles', () => {
    const press = exercise('press', ['shoulders']);
    const curl = exercise('curl', ['biceps']);
    const assist = exercise('assist', ['traps'], ['shoulders']);
    const available = [press, curl];
    const picked = (assistSets: number) =>
      ids(run({
        available,
        all: [press, curl, assist],
        done: [did('press', '2026-07-01', 0), did('curl', '2026-07-04', 0),
          did('assist', '2026-07-09', assistSets)],
      }));

    // Shoulders were last trained 9 days ago and biceps 6: scores are 9 - assistSets / 2 and 6.
    it('counts a secondary set as half', () => {
      // 6.5 beats 6; a full count would give 5, capped.
      expect(picked(5)).toEqual(['press', 'curl']);
      // 5.5 loses to 6; no count would give 9.
      expect(picked(7)).toEqual(['curl', 'press']);
    });

    it('does not reset the days since a muscle was a primary muscle', () => {
      const picks = run({
        available: [press],
        all: [press, assist],
        done: [did('press', '2026-07-01'), did('assist', '2026-07-09')],
      });
      expect(picks[0].daysAgo).toBe(9);
    });
  });

  it('skips a muscle with no candidate left and still returns three picks', () => {
    const press = exercise('press', ['shoulders']);
    const list = [bench, pulldown, squat, press];
    const picks = run({ available: list, all: list, done: [did('bench', '2026-07-10')] });
    expect(ids(picks)).toEqual(['pulldown', 'squat', 'press']);
  });

  it('never picks the same exercise twice and moves on when it was the only one', () => {
    const pull = exercise('pull', ['chest', 'lats']);
    const press = exercise('press', ['shoulders']);
    const list = [pull, squat, press];
    expect(ids(run({ available: list, all: list, done: [] }))).toEqual(['pull', 'squat', 'press']);
  });

  it('returns at most three picks', () => {
    const press = exercise('press', ['shoulders']);
    const list = [bench, pulldown, squat, press];
    expect(run({ available: list, all: list, done: [] })).toHaveLength(3);
  });

  it('ignores history for exercises it does not know', () => {
    expect(ids(run({ done: [did('unknown', '2026-07-09')] }))).toEqual(['bench', 'pulldown', 'squat']);
  });

  it('offers another muscle once it has been trained as a primary muscle', () => {
    expect(run({ available: [neckCurl], done: [did('neckCurl', '2026-07-01')] })).toEqual([
      { exerciseId: 'neckCurl', muscle: 'neck', daysAgo: 9 },
    ]);
  });

  it('does not offer another muscle trained only as a secondary muscle', () => {
    const row = exercise('row', ['lats'], ['neck']);
    expect(run({ available: [neckCurl], all: [neckCurl, row], done: [did('row', '2026-07-01')] }))
      .toEqual([]);
  });

  it('counts distinct days over the whole history, not entries', () => {
    const history = [
      did('bench', '2026-06-01'), did('bench', '2026-06-01'), did('bench', '2026-06-01'),
      did('fly', '2025-01-01'), did('fly', '2025-01-08'),
    ];
    expect(ids(run({ available: [bench, fly], done: history }))).toEqual(['fly']);
  });

  it('breaks an equal day count by the lower common value, then by name', () => {
    expect(ids(run({ available: [fly, bench], done: [] }))).toEqual(['bench']);
    const dip = exercise('dip', ['chest']);
    expect(ids(run({ available: [dip, bench], done: [] }))).toEqual(['bench']);
  });

  it('prefers the lower common value over the earlier name', () => {
    const early = exercise('aPress', ['chest'], [], 2);
    const late = exercise('zPress', ['chest'], [], 1);
    const list = [early, late];
    expect(ids(run({ available: list, all: list, done: [] }))).toEqual(['zPress']);
  });

  it('takes the latest of several dates for a muscle, in any order', () => {
    const picks = run({ available: [bench], done: [did('bench', '2026-07-08'), did('bench', '2026-06-20')] });
    expect(picks[0].daysAgo).toBe(2);
  });

  it('orders tied other muscles by name, after a tied main muscle', () => {
    const shrug = exercise('shrug', ['traps']);
    const press = exercise('press', ['shoulders']);
    const list = [shrug, neckCurl, press];
    const history = [did('shrug', '2026-07-01'), did('neckCurl', '2026-07-01'), did('press', '2026-07-01')];
    expect(ids(run({ available: list, all: list, done: history }))).toEqual(['press', 'neckCurl', 'shrug']);
  });

  it('counts sets once, in full, for a muscle listed as both primary and secondary', () => {
    const both = exercise('both', ['chest'], ['chest']);
    const list = [both, pulldown];
    const picked = (lastPulldown: string) => ids(run({
      available: list,
      all: list,
      done: [did('both', '2026-07-04', 4), did('pulldown', lastPulldown, 0)],
    }));
    // Chest scores 6 - 4 = 2; lats scores its days of rest.
    expect(picked('2026-07-09')).toEqual(['both', 'pulldown']);
    expect(picked('2026-07-07')).toEqual(['pulldown', 'both']);
  });

  describe('dates after today', () => {
    // Travelling west across time zones can leave a workout dated tomorrow.
    const tomorrow = '2026-07-11';

    it('does not suggest the exercise again', () => {
      expect(ids(run({ done: [did('bench', tomorrow)] }))).not.toContain('bench');
    });

    it('reports 0 days, never a negative number', () => {
      expect(run({ available: [fly], done: [did('bench', tomorrow)] })).toEqual([
        { exerciseId: 'fly', muscle: 'chest', daysAgo: 0 },
      ]);
    });

    it('counts the sets and the rest as today', () => {
      // Lats score 1 - 3 = -2. Chest, done as today, scores 0 minus its sets.
      const picked = (benchSets: number) => ids(run({
        available: [fly, pulldown],
        done: [did('bench', '2026-07-20', benchSets), did('pulldown', '2026-07-09', 3)],
      }));
      expect(picked(1)).toEqual(['fly', 'pulldown']);
      expect(picked(3)).toEqual(['pulldown', 'fly']);
    });
  });

  it('does not change its inputs', () => {
    const input = structuredClone({ available: [fly, bench, squat], all, done, today });
    const before = structuredClone(input);
    suggestNext(input);
    expect(input).toEqual(before);
  });
});

describe('MAIN_MUSCLES', () => {
  it('lists the muscles in tie order', () => {
    expect(MAIN_MUSCLES).toEqual(['chest', 'lats', 'quadriceps', 'shoulders', 'hamstrings',
      'middle back', 'triceps', 'biceps', 'glutes', 'calves', 'abdominals']);
  });
});

describe('exercisesFor', () => {
  it('lists a secondary muscle under little', () => {
    expect(exercisesFor('triceps', all)).toEqual({ main: [], little: [bench] });
  });

  it('keeps the order of the list', () => {
    const dip = exercise('dip', ['triceps']);
    const pushdown = exercise('pushdown', ['triceps']);
    const press = exercise('press', ['shoulders'], ['triceps']);
    expect(exercisesFor('triceps', [pushdown, press, dip, bench]))
      .toEqual({ main: [pushdown, dip], little: [press, bench] });
  });

  it('puts an exercise listing the muscle as both in main only', () => {
    const both = exercise('both', ['chest'], ['chest']);
    expect(exercisesFor('chest', [both])).toEqual({ main: [both], little: [] });
  });
});

describe('suggestNext with a focus', () => {
  const press = exercise('press', ['shoulders']);
  const pushdown = exercise('pushdown', ['triceps']);
  const crunch = exercise('crunch', ['abdominals']);
  const plank = exercise('plank', ['abdominals'], [], 2);
  const extension = exercise('extension', ['lower back']);
  const list = [...all, press, pushdown, crunch, plank, extension];
  const focused = (focus: NextInput['focus'], history: DoneExercise[] = [], available = list) =>
    suggestNext({ available, all: list, done: history, today, focus });

  it('push offers only push muscles', () => {
    expect(ids(focused('push'))).toEqual(['bench', 'press', 'pushdown']);
  });

  it('ranks the muscles of the focus by rest', () => {
    expect(ids(focused('push', [did('bench', '2026-07-09')]))).toEqual(['press', 'pushdown', 'bench']);
  });

  it('core fills three picks from two muscles', () => {
    expect(focused('core').map((pick) => [pick.exerciseId, pick.muscle])).toEqual(
      [['crunch', 'abdominals'], ['extension', 'lower back'], ['plank', 'abdominals']]);
  });

  describe('muscles that are not a main one', () => {
    const row = exercise('row', ['middle back']);
    const curl = exercise('curl', ['biceps']);
    const hammer = exercise('hammer', ['biceps'], [], 2);
    const dip = exercise('dip', ['triceps'], [], 2);
    const legCurl = exercise('legCurl', ['hamstrings']);
    const thrust = exercise('thrust', ['glutes']);
    const calfRaise = exercise('calfRaise', ['calves']);
    const shrug = exercise('shrug', ['traps']);
    const hang = exercise('hang', ['forearms']);
    const abductor = exercise('abductor', ['abductors']);
    const adductor = exercise('adductor', ['adductors']);
    const gym = [...list, row, curl, hammer, dip, legCurl, thrust, calfRaise, shrug, hang, abductor, adductor];
    const pick = (focus: NextInput['focus'], history: DoneExercise[] = [], available = gym) =>
      ids(suggestNext({ available, all: gym, done: history, today, focus }));

    it.each([
      ['pull', ['pulldown', 'row', 'curl']], ['upper', ['bench', 'press', 'pushdown']], ['arms', ['curl', 'pushdown', 'hammer']],
      ['legs', ['squat', 'legCurl', 'thrust']],
    ] as const)('are not offered on a first %s day', (focus, expected) => {
      expect(pick(focus)).toEqual(expected);
    });

    it.each([
      ['pull', ['pulldown', 'row', 'curl'], ['pulldown', 'row', 'curl']],
      ['upper', ['bench', 'press', 'pushdown', 'pulldown', 'row', 'curl'], ['bench', 'press', 'pushdown']],
      ['arms', ['pushdown', 'curl'], ['pushdown', 'curl', 'dip']],
      ['legs', ['squat', 'legCurl', 'thrust', 'calfRaise'], ['squat', 'legCurl', 'thrust']],
    ] as const)('come after the main ones on a %s day, however lately those were trained', (focus, trained, expected) => {
      const history = trained.map((id, i) => did(id, `2026-07-0${i + 2}`));
      expect(pick(focus, history)).toEqual(expected);
    });

    it.each([['pull', 'shrug'], ['upper', 'hang'], ['arms', 'hang'], ['legs', 'abductor']] as const)(
      'count as normal on a %s day once trained directly', (focus, id) => {
        const recent = gym.filter((one) => one.primary.some((muscle) => MAIN_MUSCLES.includes(muscle)))
          .map((one) => did(one.id, '2026-07-08'));
        expect(pick(focus, recent)).not.toContain(id);
        expect(pick(focus, [...recent, did(id, '2026-06-20')])[0]).toBe(id);
      });

    it('fill the list when nothing else is left', () => {
      expect(pick('pull', [], [curl, shrug, hang])).toEqual(['curl', 'shrug', 'hang']);
      expect(pick('legs', [did('squat', today)], [squat, abductor])).toEqual(['abductor']);
    });

    it('take turns on a core day, which has only one main muscle', () => {
      expect(pick('core', [did('crunch', '2026-07-08')])).toEqual(['extension', 'crunch', 'plank']);
    });
  });

  it('gives fewer than three picks when no exercise is left', () => {
    expect(ids(focused('core', [], [crunch, extension]))).toEqual(['crunch', 'extension']);
    expect(focused('core', [], [bench])).toEqual([]);
  });

  it('no focus gives the same picks as before', () => {
    const history = [did('bench', '2026-07-09'), did('pulldown', '2026-07-04')];
    expect(focused(null, history)).toEqual(focused(undefined, history));
    expect(ids(focused(null, history))).toEqual(['squat', 'crunch', 'press']);
    // Without a focus a muscle gets one pick, however few muscles there are.
    expect(ids(focused(null, [], [crunch, plank]))).toEqual(['crunch']);
  });
});
