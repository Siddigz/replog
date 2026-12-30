// Pull-ups and the like, with weight added on one day and help from the assisted machine on another.
import { beforeEach, describe, expect, it } from 'vitest';
import type { LocalDate, Unit } from '../core/types';
import { readExercise } from './exercise';
import type { ExerciseView } from './exercise';
import { readExerciseSettings, saveExerciseSettings } from './exerciseSettings';
import { addGym } from './gyms';
import { signed, suggestedOn, sideAfter } from './help';
import type { Side } from './help';
import { startWorkout } from './home';
import { deleteSet, editSet, logNext, undoDelete } from './logging';
import { settings } from './settings';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { readWorkout } from './workout';

const NOW = at('2026-03-05 18:00');
const PULL_UP = 'Pullups';

let test: TestStore;
let id: string;

type Amount = [weight: number, reps: number];

const read = async (exerciseId = PULL_UP): Promise<ExerciseView> =>
  (await readExercise(test.store, { exerciseId, machineId: null, workoutId: id }, test.clock.now, ZONE))!;

async function earlier(date: LocalDate, sets: Amount[], unit: Unit = 'lb', exerciseId = PULL_UP): Promise<void> {
  const time = at(`${date} 18:00`);
  const workoutId = await test.store.put('workouts', { date, started_at: time, ended_at: time });
  for (const [weight, reps] of sets) {
    await test.store.logSet({ workoutId, exerciseId, machineId: null, weight, unit, reps, seconds: null, suggestedReps: null });
  }
}

/** Presses Log set with what the boxes start with, or with what the owner chose. */
async function press({ side, weight, reps }: { side?: Side; weight?: number; reps?: number } = {}): Promise<string> {
  test.clock.now += 60_000;
  const view = await read();
  const chosen = side ?? view.sides!.start;
  const boxes = suggestedOn(view, chosen);
  const logged = await logNext(test.store, {
    workoutId: id, exerciseId: PULL_UP, machineId: null, number: view.next, unit: view.setup.unit, seconds: null,
    weight: weight === undefined ? boxes.weight! : signed(chosen, weight), reps: reps ?? boxes.reps, suggestedReps: boxes.suggestedReps,
  }, test.clock.now);
  if (typeof logged === 'string') throw new Error(logged);
  return logged.id;
}

const table = (view: ExerciseView) => view.rows.map(({ last, today, hint }) => [last, today?.text ?? null, hint]);

beforeEach(async () => {
  test = await openTestStore(NOW);
  for (const key of [PULL_UP, 'Bench_Dips']) {
    await test.store.put('exercises', { id: key, name: key, kind: 'bodyweight', everywhere: 1, primary_muscles: '["lats"]' });
  }
  await addGym(test.store, 'Gym A', NOW);
  id = await startWorkout(test.store, NOW, ZONE);
});

describe('what it says', () => {
  it('writes help, body weight and added weight in words, never with a minus', async () => {
    await earlier('2026-03-03', [[-52.5, 8], [0, 8], [25, 1]]);
    await press();
    const view = await read();
    expect(table(view)).toEqual([
      ['Help 52.5 lb × 8', 'Help 52.5 lb × 8', null], ['Body weight × 8', null, 'One more rep'], ['+25 lb × 1', null, null],
    ]);
    expect(JSON.stringify([view.rows, view.bests, view.reason])).not.toMatch(/"[^"]*-\d+(\.\d+)? lb/);
  });

  it('leaves other body-weight exercises as they are', async () => {
    await earlier('2026-03-03', [[0, 12], [25, 8]], 'lb', 'Bench_Dips');
    const view = await read('Bench_Dips');
    expect(view.sides).toBeNull();
    expect(table(view).map(([last]) => last)).toEqual(['12 reps', '25 × 8']);
  });

  it('says how much less help it is, or what weight to add', async () => {
    await earlier('2026-03-03', [[-10, 12]]);
    expect((await read()).rows[0].hint).toBe('5 lb less help');
    await earlier('2026-03-04', [[0, 12]]);
    expect(await read()).toMatchObject({ suggestion: { weight: 5, reps: 8 }, rows: [{ hint: '5 lb more' }] });
  });

  it('says it on the card of today', async () => {
    await press({ side: 'help', weight: 30, reps: 8 });
    await press({ weight: 0, reps: 5 });
    await press({ side: 'added', weight: 5, reps: 3 });
    const { done } = (await readWorkout(test.store, id, test.clock.now, ZONE))!;
    expect(done[0].sets.map(({ load }) => load)).toEqual(['Help 30 lb', 'Body weight', '+5 lb']);
  });

  it('says why after a break, on both sides', async () => {
    await earlier('2026-01-20', [[-50, 10]]);
    expect(await read()).toMatchObject({ suggestion: { weight: -55 }, reason: 'More help today, after 6 weeks without back' });
    await earlier('2026-01-21', [[50, 5]]);
    expect(await read()).toMatchObject({ suggestion: { weight: 45 }, reason: 'Lighter today, after 6 weeks without back' });
  });

  it('says what it builds back up to', async () => {
    await earlier('2026-01-10', [[-20, 10]]);
    await earlier('2026-03-03', [[-30, 10]]);
    expect(await read()).toMatchObject({ suggestion: { weight: -25 }, reason: 'Building back up to Help 20 lb' });
    await earlier('2026-01-11', [[0, 10]]);
    expect((await read()).reason).toBe('Building back up to body weight');
  });
});

describe('Added or Help', () => {
  it('starts at added weight, at 0', async () => {
    const view = await read();
    expect(view).toMatchObject({ startWeight: 0, sides: { start: 'added', other: { weight: 0, reps: null } } });
    expect(suggestedOn(view, 'help')).toMatchObject({ weight: 0, reps: null, suggestedReps: null });
  });

  it('starts as it was last time, and the other side goes on from what was last done there', async () => {
    await earlier('2026-03-01', [[15, 9], [25, 6]]);
    await earlier('2026-03-03', [[-50, 10]]);
    const view = await read();
    expect(view.sides).toMatchObject({ start: 'help' });
    expect(suggestedOn(view, 'help')).toMatchObject({ weight: -50, reps: 11, suggestedReps: 11 });
    expect(suggestedOn(view, 'added')).toMatchObject({ weight: 15, reps: 9, suggestedReps: 9 });
  });

  it('never turns added weight into as much help', async () => {
    await earlier('2026-03-03', [[25, 6]]);
    expect(suggestedOn(await read(), 'help')).toMatchObject({ weight: 0, reps: 7, suggestedReps: null });
  });

  it('stays at help when that has come down to body weight, and changes for the first added weight', async () => {
    await earlier('2026-03-03', [[-5, 12]]);
    expect(await read()).toMatchObject({ suggestion: { weight: 0 }, sides: { start: 'help' } });
    await earlier('2026-03-04', [[0, 12]]);
    expect(await read()).toMatchObject({ suggestion: { weight: 5 }, sides: { start: 'added', other: { weight: 0, reps: 13 } } });
  });

  it('stays on the side chosen today', async () => {
    await earlier('2026-03-03', [[25, 6], [25, 5], [25, 4]]);
    await press({ side: 'help', weight: 40, reps: 9 });
    expect(await read()).toMatchObject({ suggestion: { weight: -40, reps: 9 }, sides: { start: 'help', other: { weight: 25 } } });
    await press();
    expect((await read()).today.map(({ text }) => text)).toEqual(['Help 40 lb × 9', 'Help 40 lb × 9']);
  });

  it('gives a set to correct the same choice, in its own unit', async () => {
    await earlier('2026-03-01', [[-20, 8]], 'kg');
    await earlier('2026-03-03', [[25, 6]]);
    await press();
    await settings(test.store).set('unit', 'kg');
    const [set] = (await read()).today;
    expect(set).toMatchObject({ weight: 25, unit: 'lb', text: '+11.3 kg × 7', sides: { start: 'added', other: { weight: -45 } } });
  });

  it('signs a number without making a minus zero', () => {
    expect(signed('help', 50)).toBe(-50);
    expect(Object.is(signed('help', 0), 0)).toBe(true);
    expect(signed('added', 50)).toBe(50);
  });
});

describe('a suggestion for each side', () => {
  /** What the boxes start with on both sides, as weight and reps. */
  const both = async () => {
    const view = await read();
    const [added, help] = (['added', 'help'] as const).map((side) => suggestedOn(view, side)).map(({ weight, reps }) => [weight, reps]);
    return { added, help };
  };

  it('is lighter on both sides after a break, and says why', async () => {
    await earlier('2026-01-18', [[50, 8]]);
    await earlier('2026-01-20', [[-50, 12]]);
    const view = await read();
    expect(await both()).toEqual({ added: [45, 8], help: [-55, 12] });
    expect(view).toMatchObject({
      reason: 'More help today, after 6 weeks without back', sides: { start: 'help', other: { reason: 'Lighter today, after 6 weeks without back' } },
    });
  });

  it('is lighter the other way round as well', async () => {
    await earlier('2026-01-18', [[-50, 12]]);
    await earlier('2026-01-20', [[50, 12]]);
    expect(await both()).toEqual({ added: [45, 12], help: [-55, 12] });
  });

  it('does not go past what was done before a break on the second side either', async () => {
    await earlier('2026-01-18', [[50, 12]]);
    await earlier('2026-01-20', [[-50, 12]]);
    await earlier('2026-03-03', [[-55, 12]]);
    expect(await both()).toEqual({ added: [45, 12], help: [-50, 12] });
  });

  it('repeats a side that was not done for over 4 weeks while the other was', async () => {
    await earlier('2026-01-20', [[25, 6]]);
    for (const day of ['01-27', '02-03', '02-10', '02-17', '02-24', '03-03']) await earlier(`2026-${day}`, [[-50, 9]]);
    expect(await both()).toEqual({ added: [25, 6], help: [-50, 10] });
    expect((await read()).sides).toMatchObject({ start: 'help', other: { reason: 'Same as last time, 6 weeks ago' } });
  });

  it('still goes up on a side that was not done for exactly 4 weeks', async () => {
    await earlier('2026-02-05', [[25, 6]]);
    for (const day of ['02-12', '02-19', '02-26', '03-03']) await earlier(`2026-${day}`, [[-50, 9]]);
    expect((await both()).added).toEqual([25, 7]);
  });

  it('is lighter from 8 weeks on, as after any break of that length, and builds back up', async () => {
    const weeks = ['01-08', '01-15', '01-22', '01-29', '02-05', '02-12', '02-19', '02-26', '03-03'];
    await earlier('2026-01-01', [[50, 8]]);
    for (const day of weeks) await earlier(`2026-${day}`, [[-50, 9]]);
    const view = await read();
    expect(view.sides!.other).toMatchObject({ weight: 40, reps: 8, reason: 'Lighter today, after 9 weeks' });
    await earlier('2026-03-04', [[40, 8]]);
    expect(await read()).toMatchObject({ suggestion: { weight: 45, reps: 8 }, reason: 'Building back up to +50 lb' });
  });

  it('is the same with help after weeks with a belt', async () => {
    await earlier('2026-01-01', [[-50, 9]]);
    for (const day of ['01-08', '01-20', '02-02', '02-14', '02-26', '03-03']) await earlier(`2026-${day}`, [[25, 6]]);
    expect((await read()).sides!.other).toMatchObject({ weight: -60, reps: 9, reason: 'More help today, after 9 weeks' });
  });

  it('has all sets of the last day on that side, and gives no step for doing them again', async () => {
    await earlier('2026-03-01', [[25, 6], [25, 5], [25, 4]]);
    await earlier('2026-03-03', [[-50, 10]]);
    expect(suggestedOn(await read(), 'added')).toMatchObject({ weight: 25, reps: 7, suggestedReps: 7 });
    await press({ side: 'added', reps: 6 });
    expect((await both()).added).toEqual([25, 5]);
    await press();
    expect((await both()).added).toEqual([25, 4]);
    await press();
    await test.store.put('workouts', { id, ended_at: test.clock.now });
    test.clock.now += 2 * 86_400_000;
    id = await startWorkout(test.store, test.clock.now, ZONE);
    expect((await both()).added).toEqual([25, 7]);
  });

  it('goes up on both sides over ten days in turn', async () => {
    await earlier('2026-03-03', [[-50, 10]]);
    await earlier('2026-03-04', [[25, 10]]);
    const done: Record<Side, unknown[]> = { added: [], help: [] };
    for (let day = 0; day < 10; day++) {
      const side = day % 2 === 0 ? 'help' : 'added';
      const { weight, reps } = suggestedOn(await read(), side);
      done[side].push([weight, reps]);
      await press({ side });
      await test.store.put('workouts', { id, ended_at: test.clock.now });
      test.clock.now += 2 * 86_400_000;
      id = await startWorkout(test.store, test.clock.now, ZONE);
    }
    expect(done.help).toEqual([[-50, 11], [-50, 12], [-45, 8], [-45, 9], [-45, 10]]);
    expect(done.added).toEqual([[25, 11], [25, 12], [30, 8], [30, 9], [30, 10]]);
  });

  /** Ends the workout, with the next one two days later. */
  const nextDay = async () => {
    await test.store.put('workouts', { id, ended_at: test.clock.now });
    test.clock.now += 2 * 86_400_000;
    id = await startWorkout(test.store, test.clock.now, ZONE);
  };

  it('collects reps at body weight with help in turn with belt days, which go on by themselves', async () => {
    await earlier('2026-03-01', [[50, 8]]);
    await earlier('2026-03-03', [[-5, 12]]);
    const done: Record<Side, unknown[]> = { added: [], help: [] };
    const starts: Side[] = [];
    for (let day = 0; day < 20; day++) {
      const side = day % 2 === 0 ? 'added' : 'help';
      const view = await read();
      starts.push(view.sides!.start);
      const { weight, reps } = suggestedOn(view, side);
      done[side].push([weight, reps]);
      await press({ side });
      await nextDay();
    }
    expect(done.added).toEqual([[50, 9], [50, 10], [50, 11], [50, 12], [55, 8], [55, 9], [55, 10], [55, 11], [55, 12], [60, 8]]);
    expect(done.help).toEqual([[0, 8], [0, 9], [0, 10], [0, 11], [0, 12], [0, 13], [0, 14], [0, 15], [0, 16], [0, 17]]);
    // As the day before it.
    expect(starts).toEqual(Array.from({ length: 20 }, (_, day) => (day % 2 === 0 ? 'help' : 'added')));
  });

  it('stops at 20 reps at body weight once there was a belt day, and never asks for fewer than were done', async () => {
    await earlier('2026-02-20', [[50, 8]]);
    await earlier('2026-03-01', [[0, 19]]);
    expect(await both()).toEqual({ added: [50, 9], help: [0, 20] });
    await earlier('2026-03-02', [[0, 20]]);
    expect(await both()).toEqual({ added: [50, 9], help: [0, 20] });
    await earlier('2026-03-03', [[0, 23]]);
    expect(await both()).toEqual({ added: [50, 9], help: [0, 23] });
  });

  it('starts with Help after a day with only body weight once there was a belt day', async () => {
    await earlier('2026-03-01', [[50, 8]]);
    await earlier('2026-03-03', [[0, 12]]);
    expect(await read()).toMatchObject({ suggestion: { weight: 0, reps: 13 }, sides: { start: 'help', other: { weight: 50, reps: 9 } } });
  });

  it('still has the belt weight after sets at body weight today', async () => {
    await earlier('2026-03-01', [[50, 8], [50, 7]]);
    await earlier('2026-03-03', [[0, 12]]);
    await press();
    expect((await both()).added).toEqual([50, 9]);
    await press({ side: 'added' });
    expect((await both()).added).toEqual([50, 7]);
    // An easier one at the end is part of the day.
    await press({ side: 'added', weight: 0, reps: 6 });
    expect((await both()).added).toEqual([0, 6]);
  });

  it('stays on the side of the last set today, unless last time changed there', async () => {
    await earlier('2026-03-01', [[0, 8], [25, 6]]);
    await earlier('2026-03-03', [[-20, 10], [-20, 10], [0, 12]]);
    const start = async () => (await read()).sides!.start;
    expect(await start()).toBe('help');
    await press();
    await press();
    expect(await start()).toBe('help');
    await press({ side: 'added', weight: 25, reps: 6 });
    expect(await start()).toBe('added');
  });

  it('changes sides where last time did, also over body weight', async () => {
    await earlier('2026-03-03', [[25, 5], [0, 8], [-50, 8], [-50, 8]]);
    const starts: Side[] = [];
    for (let i = 0; i < 5; i++) {
      starts.push((await read()).sides!.start);
      await press();
    }
    expect(starts).toEqual(['added', 'added', 'help', 'help', 'help']);
    // Then the next one is where the last set was, whatever last time had before.
    await press({ side: 'added', weight: 25, reps: 3 });
    expect((await read()).sides!.start).toBe('added');
  });

  it('comes from help over body weight to added weight, also behind an easier set', async () => {
    await earlier('2026-03-01', [[-20, 10], [-5, 12]]);
    await press();
    expect(await read()).toMatchObject({ suggestion: { weight: 0, reps: 8 }, sides: { start: 'help' } });
    await earlier('2026-03-03', [[-20, 10], [0, 12]]);
    expect(await read()).toMatchObject({ suggestion: { weight: 5, reps: 8 }, sides: { start: 'added' } });
    expect(await both()).toEqual({ added: [5, 8], help: [0, 13] });
  });

  it('keeps help below 0 and added weight above it, with body weight on both sides', async () => {
    await earlier('2026-03-03', [[0, 12]]);
    expect(await both()).toEqual({ added: [5, 8], help: [0, 13] });
  });

  it('does not take a set at body weight on a day of the other side for the last one', async () => {
    await earlier('2026-02-27', [[-50, 9]]);
    await earlier('2026-03-01', [[0, 8], [25, 5]]);
    expect((await both()).help).toEqual([-50, 10]);
    await press({ side: 'added', weight: 0, reps: 8 });
    await press({ side: 'added', weight: 25, reps: 6 });
    expect((await both()).help).toEqual([-50, 10]);
  });

  it('goes through a day with both sides as it was done, each going up', async () => {
    await earlier('2026-03-03', [[-50, 8], [25, 5]]);
    expect(await read()).toMatchObject({ suggestion: { weight: -50, reps: 9 }, sides: { start: 'help' } });
    await press();
    expect(await read()).toMatchObject({ suggestion: { weight: 25, reps: 6 }, sides: { start: 'added' } });
    await press();
    expect(await both()).toEqual({ added: [25, 6], help: [-50, 9] });
  });

  it('goes past body weight on a day with both sides, and does not start again at it', async () => {
    await earlier('2026-03-03', [[-50, 8], [0, 5], [25, 1]]);
    const found = [];
    for (let i = 0; i < 4; i++) {
      found.push(suggestedOn(await read(), null));
      await press();
    }
    expect(found.map(({ weight, reps }) => [weight, reps])).toEqual([[-50, 8], [0, 6], [25, 2], [25, 2]]);
  });

  it('starts the other side at its own first set, whatever warm-up there was today', async () => {
    await earlier('2026-03-01', [[-50, 10], [-50, 9]]);
    await earlier('2026-03-03', [[0, 8], [25, 5]]);
    await press();
    await press();
    expect((await both()).help).toEqual([-50, 11]);
    await press({ side: 'help' });
    expect((await both()).help).toEqual([-50, 9]);
  });

  it('does not use up the plan with help by a first set at body weight', async () => {
    await earlier('2026-03-03', [[-50, 10], [-50, 9]]);
    await press({ weight: 0, reps: 3 });
    expect((await both()).help).toEqual([-50, 11]);
    await press({ side: 'help' });
    expect((await both()).help).toEqual([-50, 9]);
  });

  it('counts a first set at body weight when the last day with help began with one', async () => {
    await earlier('2026-03-01', [[-50, 10]]);
    await earlier('2026-03-03', [[0, 4], [-50, 10]]);
    expect((await both()).help).toEqual([0, 5]);
    await press({ weight: 0, reps: 4 });
    expect((await both()).help).toEqual([-50, 10]);
  });

  it('stays on the side that was chosen after a set at body weight, such as a warm-up', async () => {
    await earlier('2026-03-01', [[0, 8], [25, 6]]);
    await earlier('2026-03-03', [[-50, 10]]);
    await press({ side: 'added' });
    const view = await read();
    expect(view.today).toMatchObject([{ weight: 0, reps: 8 }]);
    expect(suggestedOn(view, sideAfter('added', 0) ?? view.sides!.start)).toMatchObject({ weight: 25, reps: 7 });
    // Any other set says which side it is.
    expect([sideAfter('added', 25), sideAfter('help', -50), sideAfter(undefined, 0)]).toEqual([undefined, undefined, undefined]);
  });

  it('goes on with help after a break that was before added weight', async () => {
    await earlier('2026-01-20', [[25, 6]]);
    await earlier('2026-03-03', [[-50, 10]]);
    expect(await read()).toMatchObject({ suggestion: { weight: -50, reps: 11 }, reason: null });
  });
});

describe('one history', () => {
  it('goes from help over body weight to added weight and back', async () => {
    const days: [LocalDate, Amount][] = [
      ['2026-02-20', [-10, 12]], ['2026-02-22', [-5, 12]], ['2026-02-24', [0, 12]], ['2026-02-26', [5, 12]], ['2026-02-28', [-50, 12]],
    ];
    const found = [];
    for (const [date, set] of days) {
      await earlier(date, [set]);
      found.push((await read()).suggestion);
    }
    expect(found).toEqual([-5, 0, 5, 10, -45].map((weight) => ({ weight, reps: 8 })));
  });

  it('marks records on the way', async () => {
    await earlier('2026-03-03', [[-20, 8]]);
    for (const set of [
      { side: 'help', weight: 25, reps: 8 }, { side: 'help', weight: 15, reps: 5 }, { side: 'help', weight: 0, reps: 3 },
      { side: 'added', weight: 10, reps: 1 }, { side: 'help', weight: 5, reps: 3 },
    ] as const) await press(set);
    const view = await read();
    expect(view.today.map(({ text, record }) => [text, record])).toEqual([
      ['Help 25 lb × 8', false], ['Help 15 lb × 5', true], ['Body weight × 3', true], ['+10 lb × 1', true], ['Help 5 lb × 3', false],
    ]);
    expect(view.bests).toMatchObject({ kind: 'weight', rows: [
      { reps: 1, weight: 10, load: '+10 lb' }, { reps: 2, weight: 0, load: 'Body weight' }, { reps: 3, weight: 0 },
      { reps: 4, weight: -15, load: 'Help 15 lb' }, { reps: 5, weight: -15 }, { reps: 6, weight: -20 }, { reps: 7, weight: -20 }, { reps: 8, weight: -20 },
    ] });
  });

  it('shows the best weights with help only, and the most reps with body weight only', async () => {
    await earlier('2026-03-02', [[0, 8]]);
    expect((await read()).bests.kind).toBe('reps');
    await earlier('2026-03-03', [[-50, 9]]);
    const { bests } = await read();
    expect(bests.kind === 'weight' && bests.rows.at(-1)).toMatchObject({ reps: 9, weight: -50, load: 'Help 50 lb' });
  });

  it('mixes lb and kg', async () => {
    await earlier('2026-03-02', [[-20, 12]], 'kg');
    const view = await read();
    expect(view).toMatchObject({ suggestion: { weight: -40, reps: 8 }, rows: [{ last: 'Help 44.1 lb × 12' }] });
    await press({ side: 'help', weight: 44, reps: 12 });
    expect((await read()).today[0].record).toBe(false);
    await settings(test.store).set('unit', 'kg');
    expect((await read()).today[0].text).toBe('Help 20 kg × 12');
  });

  it('suggests a set with help after one without, as it was done', async () => {
    await earlier('2026-03-03', [[0, 6], [-50, 10]]);
    await press();
    expect(await read()).toMatchObject({ suggestion: { weight: -50, reps: 10 }, sides: { start: 'help' }, today: [{ text: 'Body weight × 7', record: true }] });
  });
});

describe('correcting', () => {
  it('changes a set to the other side, and its record with it', async () => {
    await earlier('2026-03-03', [[-20, 8]]);
    const setId = await press({ side: 'added', weight: 25, reps: 8 });
    expect((await read()).today[0].record).toBe(true);
    await editSet(test.store, { workoutId: id, setId, weight: -25, reps: 8, seconds: null }, test.clock.now);
    expect((await read()).today[0]).toMatchObject({ text: 'Help 25 lb × 8', record: false });
  });

  it('brings back a deleted set with its help', async () => {
    const setId = await press({ side: 'help', weight: 25, reps: 8 });
    await deleteSet(test.store, { workoutId: id, setId }, test.clock.now);
    await undoDelete(test.store, { workoutId: id, setId }, test.clock.now);
    expect((await read()).today.map(({ text }) => text)).toEqual(['Help 25 lb × 8']);
  });

  it('refuses help for any other exercise, for a hold, and more than can be typed', async () => {
    const set = { workoutId: id, exerciseId: PULL_UP, machineId: null, number: 1, unit: 'lb', weight: -5, reps: 5, seconds: null, suggestedReps: null } as const;
    const tries = [{ exerciseId: 'Bench_Dips' }, { reps: null, seconds: 5 }, { weight: -10_000 }];
    for (const wrong of tries) await expect(logNext(test.store, { ...set, ...wrong }, NOW)).rejects.toThrow('Not a set');
    const logged = await logNext(test.store, { ...set, exerciseId: 'Bench_Dips', weight: 5 }, NOW);
    const setId = (logged as { id: string }).id;
    await expect(editSet(test.store, { workoutId: id, setId, weight: -5, reps: 5, seconds: null }, NOW)).rejects.toThrow('Not a set');
  });
});

it('keeps such an exercise a body-weight one', async () => {
  const of = { exerciseId: PULL_UP, machineId: null, gymId: null };
  expect((await readExerciseSettings(test.store, of)).canChangeKind).toBe(false);
  await expect(saveExerciseSettings(test.store, of, { kind: 'machine' })).rejects.toThrow('kind');
});
