import { beforeEach, describe, expect, it } from 'vitest';
import type { Focus } from '../core/groups';
import { HOME } from '../core/home';
import { openNodeDb } from '../data/nodeDb';
import { importFitnotes } from '../data/fitnotes';
import { migrate } from '../data/schema';
import { createStore } from '../data/store';
import type { LogSet } from '../data/store';
import { saveExerciseSettings } from './exerciseSettings';
import { tick } from './gymList';
import { addGym, chooseGym } from './gyms';
import { startWorkout } from './home';
import { stillOpen } from './openWorkout';
import { Refused } from './refused';
import { readRest } from './rest';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { dayText, endWorkout, nextHint, readWorkout, reopenWorkout, setFocus } from './workout';
import type { Workout } from './workout';

const NOW = at('2026-03-05 18:00');
const MINUTE = 60_000;

let test: TestStore;
let gymA: string;
let id: string;
let count = 0;

const read = async (now = test.clock.now): Promise<Workout> => (await readWorkout(test.store, id, now, ZONE))!;
const nextIds = async (): Promise<string[]> => (await read()).next.map(({ exerciseId }) => exerciseId);

function log(exerciseId: string, more: Partial<LogSet> = {}): Promise<string> {
  test.clock.now += MINUTE;
  return test.store.logSet({
    workoutId: id, exerciseId, machineId: null, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null, ...more,
  });
}

/** Logs in a workout that is over, then goes on with the one in progress. */
async function earlier(date: string, work: () => Promise<unknown>, gymId = gymA): Promise<void> {
  const current = { id, now: test.clock.now };
  test.clock.now = at(`${date} 18:00`);
  id = await test.store.put('workouts', { gym_id: gymId, date, started_at: test.clock.now, ended_at: test.clock.now });
  await work();
  id = current.id;
  test.clock.now = current.now;
}

const machine = async (machineId: string, exerciseId: string, name: string, gymId = gymA): Promise<void> => {
  await test.store.put('machines', { id: machineId, exercise_id: exerciseId, name });
  await test.store.put('machine_gyms', { machine_id: machineId, gym_id: gymId });
  await test.store.put('exercise_gyms', { exercise_id: exerciseId, gym_id: gymId, available: 1 });
};

beforeEach(async () => {
  test = await openTestStore(NOW);
  const exercise = (key: string, kind: string, primary: string[], secondary: string[] = [], more = {}) =>
    test.store.put('exercises', {
      id: key, name: key, kind, everywhere: kind === 'machine' ? 0 : 1, common: 1,
      primary_muscles: JSON.stringify(primary), secondary_muscles: JSON.stringify(secondary), ...more,
    });
  await exercise('bench', 'barbell', ['chest'], ['triceps']);
  await exercise('raise', 'dumbbell', ['shoulders']);
  await exercise('dip', 'bodyweight', ['triceps']);
  await exercise('fly', 'dumbbell', ['chest'], [], { common: 2 });
  await exercise('squat', 'barbell', ['quadriceps']);
  await exercise('pullUp', 'bodyweight', ['lats']);
  await exercise('plank', 'bodyweight', ['abdominals'], [], { measure: 'time' });
  await exercise('press', 'machine', ['chest'], [], { common: 3 });
  gymA = await addGym(test.store, 'Gym A', NOW);
  id = await startWorkout(test.store, NOW, ZONE);
});

describe('what to do next', () => {
  /** What they do: every exercise that is everywhere, at the gym. */
  const usual = (date = '2026-02-20', ids = ['bench', 'raise', 'dip', 'fly', 'squat', 'pullUp', 'plank']) =>
    earlier(date, async () => { for (const one of ids) await log(one); });
  const newOne = async () => (await read()).next.find((one) => one.isNew);

  it('a push day offers push exercises and is labelled', async () => {
    await setFocus(test.store, id, 'push', NOW);
    const workout = await read();
    expect(workout.focus).toBe('push');
    expect(dayText(workout)).toBe('Push day at Gym A');
    expect(workout.next.map(({ exerciseId }) => exerciseId).sort()).toEqual(['bench', 'fly', 'raise']);
    await setFocus(test.store, id, null, NOW);
    expect(dayText(await read())).toBe('Workout at Gym A');
  });

  it('puts a muscle group never trained before one trained yesterday, but not after six workouts, imported ones too', async () => {
    const yesterday = () => usual('2026-03-04', ['bench', 'squat', 'pullUp']);
    const isNewFirst = async () => (await read()).next[0].isNew;
    await yesterday();
    expect(await isNewFirst()).toBe(true);
    for (let day = 1; day <= 4; day++) await usual(`2026-02-0${day}`, ['bench', 'squat', 'pullUp']);
    expect(await isNewFirst()).toBe(true);
    const imported = await test.store.put('workouts', { id: 'fn-2025-06-01', gym_id: null, date: '2025-06-01', started_at: at('2025-06-01 12:00'), ended_at: at('2025-06-01 12:00') });
    await test.store.logSet({ workoutId: imported, exerciseId: 'bench', machineId: null, weight: 100, unit: 'lb', reps: 8, seconds: null, suggestedReps: null });
    expect((await test.store.workoutStarts()).filter((start) => start.imported)).toHaveLength(1);
    expect(await isNewFirst()).toBe(false);
  });

  it('says why, by when its area was trained', async () => {
    await usual('2026-02-27');
    expect((await read()).next.map(({ reason }) => reason)).toEqual(['Chest, 6 days ago', 'Back, 6 days ago', 'Legs, 6 days ago']);
    await setFocus(test.store, id, 'push', NOW);
    await log('fly');
    await log('raise');
    await log('dip');
    expect((await read()).next.map(({ exerciseId, reason }) => [exerciseId, reason])).toEqual([['bench', 'Chest, today']]);
  });

  it('names a part of the chest only as the reason', async () => {
    await test.store.put('exercises', { id: 'Incline_Dumbbell_Press', name: 'Incline', kind: 'dumbbell', everywhere: 1, primary_muscles: '["chest"]' });
    await usual('2026-02-21', ['Incline_Dumbbell_Press']);
    for (const date of ['2026-02-24', '2026-02-26', '2026-02-28']) await usual(date, ['bench']);
    expect((await read()).next[0]).toMatchObject({ exerciseId: 'Incline_Dumbbell_Press', reason: 'Upper chest, 12 days ago', isNew: false });
  });

  it('an exercise hidden here is replaced', async () => {
    await usual();
    await setFocus(test.store, id, 'push', NOW);
    const hidden = await test.store.hideAt('bench', null, gymA);
    expect(await nextIds()).toContain('fly');
    expect(await nextIds()).not.toContain('bench');
    await test.store.undoHide(hidden);
    expect(await nextIds()).toContain('bench');
  });

  it('gives the next ones too when asked, after the same first three', async () => {
    await usual();
    const three = (await read()).next;
    const more = (await readWorkout(test.store, id, test.clock.now, ZONE, 5))!.next;
    expect(three).toHaveLength(3);
    expect(more).toHaveLength(5);
    expect(more.slice(0, 3)).toEqual(three);
  });

  it('never repeats an exercise of this workout, also after midnight, when its muscles still count as trained today', async () => {
    await usual();
    await setFocus(test.store, id, 'push', NOW);
    test.clock.now = at('2026-03-05 23:50');
    await log('bench');
    const before = (await read()).next;
    test.clock.now = at('2026-03-06 00:10');
    const { next } = await read();
    expect(next.map(({ exerciseId }) => exerciseId)).toEqual(before.map(({ exerciseId }) => exerciseId));
    expect(next.find(({ exerciseId }) => exerciseId === 'fly')?.reason).toBe('Chest, today');
    // Days rested says the same.
    expect((await read()).rest.find(({ group }) => group === 'Chest')?.days).toBe(0);
  });

  it('offers the machine used last here, with its own name', async () => {
    await machine('old', 'press', 'Red Press');
    await machine('new', 'press', 'Blue Press');
    await earlier('2026-02-20', () => log('press', { machineId: 'old' }));
    await earlier('2026-02-27', () => log('press', { machineId: 'new' }));
    const press = async () => (await read()).next.find(({ exerciseId }) => exerciseId === 'press');
    expect(await press()).toMatchObject({ machineId: 'new', title: 'Blue Press', type: 'Press' });
    await test.store.hideAt('press', 'new', gymA);
    expect(await press()).toMatchObject({ machineId: 'old', title: 'Red Press' });
  });

  it('offers what was done at another gym after what this one has, and says so', async () => {
    const gymB = await addGym(test.store, 'Gym B', NOW);
    await chooseGym(test.store, gymA, NOW);
    await machine('b', 'press', 'Iso Press', gymB);
    await earlier('2026-02-27', () => log('press', { machineId: 'b' }), gymB);
    expect((await read()).next[0]).toMatchObject({ exerciseId: 'press', isHere: false, isNew: false, machineId: null, title: 'press' });
    await earlier('2026-02-27', () => log('bench'));
    expect((await nextIds()).slice(0, 2)).toEqual(['bench', 'press']);
    await test.store.hideAt('press', null, gymA);
    expect(await nextIds()).not.toContain('press');
    await chooseGym(test.store, gymB, NOW);
    expect((await read()).next.find(({ exerciseId }) => exerciseId === 'press')).toMatchObject({ isHere: true, machineId: 'b' });
  });

  it('an exercise that is no longer on a machine does not show one', async () => {
    await machine('iso', 'press', 'Iso Press');
    await saveExerciseSettings(test.store, { exerciseId: 'press', machineId: 'iso', gymId: gymA }, { kind: 'barbell' });
    for (const other of ['bench', 'fly']) await test.store.remove('exercises', other);
    expect((await read()).next.find(({ exerciseId }) => exerciseId === 'press')).toMatchObject({ machineId: null, title: 'press', type: null });
  });

  it('two machines with one name show their gyms', async () => {
    const gymB = await addGym(test.store, 'Gym B', NOW);
    await chooseGym(test.store, gymA, NOW);
    await machine('a', 'press', 'Iso Press');
    await machine('b', 'press', 'Iso Press', gymB);
    await usual('2026-02-20', ['squat']);
    expect((await read()).next.find(({ exerciseId }) => exerciseId === 'press'))
      .toMatchObject({ machineId: 'a', title: 'Iso Press', type: 'Press, at Gym A' });
    await log('press', { machineId: 'a' });
    expect((await read()).done[0]).toMatchObject({ title: 'Iso Press', type: 'Press, at Gym A' });
  });

  it('without a gym offers what is everywhere', async () => {
    await machine('a', 'press', 'Iso Press');
    await test.store.put('workouts', { id, gym_id: null });
    await setFocus(test.store, id, 'push', NOW);
    const workout = await read();
    expect(workout).toMatchObject({ gymId: null, gymName: null });
    expect(dayText(workout)).toBe('Push day');
    expect(workout.next.map(({ exerciseId }) => exerciseId).sort()).toEqual(['bench', 'fly', 'raise']);
  });

  describe('history without a gym, such as an imported one', () => {
    /** Every exercise twice, at no gym, as FitNotes has it. The press is a machine that this gym is not known to have. */
    const load = (ids: string[], dates = ['2026-02-13', '2026-02-20']) => importFitnotes(test.db, {
      exercises: ids.map((name, i) => ({ id: i + 1, name, measure: 'reps' as const, sets: dates.length })),
      sets: dates.flatMap((date, day) => ids.map((_, i) => ({ id: day * 100 + i, exerciseId: i + 1, date, weightLb: 100, reps: 8, seconds: null }))),
      bodyWeights: [],
    }, new Map(ids.map((id, i) => [i + 1, id])), ZONE);

    it('gives ordinary picks at a gym, and says when it may not have one', async () => {
      await load(['press', 'squat', 'pullUp']);
      const { next } = await read();
      expect(next.slice(0, 2)).toMatchObject([
        { exerciseId: 'press', reason: 'Chest, 13 days ago', isNew: false, isHere: false, machineId: null },
        { exerciseId: 'pullUp', reason: 'Back, 13 days ago', isNew: false, isHere: true },
      ]);
      expect(next.at(-1)).toMatchObject({ isNew: true });
      // Logged here, it is here.
      await earlier('2026-02-25', () => log('press'));
      expect((await read()).next.find(({ exerciseId }) => exerciseId === 'press')).toMatchObject({ isHere: true, machineId: expect.any(String) });
    });

    it('not of what was marked as not here, nor at Home', async () => {
      await load(['press']);
      await test.store.hideAt('press', null, gymA);
      expect(await nextIds()).not.toContain('press');
      await chooseGym(test.store, HOME.id, NOW);
      expect(await nextIds()).toEqual([]);
    });

    it('comes after what the gym has for the same muscle', async () => {
      await load(['press', 'bench']);
      expect((await nextIds()).slice(0, 2)).toEqual(['bench', 'press']);
    });

    it.each([null, 'push', 'pull', 'legs', 'upper', 'arms', 'core', 'full'] as const)('gives three at a new gym for %s, from the library', async (focus) => {
      const db = openNodeDb();
      await migrate(db);
      test = { ...test, db, store: createStore(db, { now: () => test.clock.now, newId: () => `new-${++count}` }) };
      await test.store.seedLibrary();
      gymA = await addGym(test.store, 'New Gym', NOW);
      id = await startWorkout(test.store, NOW, ZONE);
      const usual = [
        'Machine_Bench_Press', 'Leverage_Incline_Chest_Press', 'Wide-Grip_Lat_Pulldown', 'Seated_Cable_Rows', 'Leg_Press', 'Lying_Leg_Curls', 'Leg_Extensions',
        'Machine_Shoulder_Military_Press', 'Machine_Lateral_Raise', 'Reverse_Machine_Flyes', 'Triceps_Pushdown', 'Machine_Bicep_Curl', 'Dumbbell_Bicep_Curl',
        'Standing_Calf_Raises', 'Crunches', 'Hanging_Leg_Raise', 'Hyperextensions_Back_Extensions',
      ];
      await load(usual);
      await setFocus(test.store, id, focus, NOW);
      const { next } = await read();
      expect(next).toHaveLength(3);
      for (const one of next) expect(one).toMatchObject({ isNew: false, exerciseId: expect.toBeOneOf(usual) });
      const kinds = new Map((await test.store.list<{ id: string; kind: string }>('exercises')).map((one) => [one.id, one.kind]));
      for (const one of next) expect(one.isHere, one.exerciseId).toBe(!['machine', 'cable'].includes(kinds.get(one.exerciseId)!));
    });
  });

  it('says when it is new, and when the gym may not have it', () => {
    const hint = (isNew: boolean, isHere: boolean) => nextHint({ isNew, isHere });
    expect([hint(false, true), hint(true, true), hint(true, false), hint(false, false)])
      .toEqual([undefined, 'New', 'New, if your gym has it', 'If your gym has it']);
  });

  describe('what is only done at Home', () => {
    beforeEach(async () => {
      await usual('2026-02-24', ['squat']);
      await chooseGym(test.store, HOME.id, NOW);
      await chooseGym(test.store, gymA, NOW);
      await tick(test.store, { exerciseId: 'pullUp', machineId: null }, HOME.id);
      await earlier('2026-02-20', () => log('pullUp'), HOME.id);
    });

    it('is not offered at a gym, but at Home', async () => {
      expect(await nextIds()).not.toContain('pullUp');
      await chooseGym(test.store, HOME.id, NOW);
      expect(await nextIds()).toEqual(['pullUp']);
    });

    it('is, once it was done at a gym or put on its list', async () => {
      // A free weight is on the list of a gym from the start, so it is taken off first.
      await test.store.hideAt('pullUp', null, gymA);
      await tick(test.store, { exerciseId: 'pullUp', machineId: null }, gymA);
      expect(await nextIds()).toContain('pullUp');
      await test.store.remove('exercise_gyms', `eg|pullUp|${gymA}`);
      expect(await nextIds()).not.toContain('pullUp');
      const gymB = await addGym(test.store, 'Gym B', NOW);
      await chooseGym(test.store, gymA, NOW);
      await earlier('2026-02-21', () => log('pullUp'), gymB);
      expect(await nextIds()).toContain('pullUp');
    });

    it('is not when it was made by them, or not done yet', async () => {
      await test.store.put('exercises', { id: 'hang', name: 'hang', kind: 'bodyweight', custom: 1, everywhere: 1, primary_muscles: '["forearms"]' });
      await earlier('2026-02-20', () => log('hang', { weight: 0 }), HOME.id);
      await tick(test.store, { exerciseId: 'plank', machineId: null }, HOME.id);
      for (const focus of [null, 'pull', 'arms', 'core'] as const) {
        await setFocus(test.store, id, focus, NOW);
        const ids = await nextIds();
        for (const one of ['hang', 'plank', 'pullUp']) expect(ids).not.toContain(one);
      }
    });

    it('is not when it was imported as one, until its row is changed', async () => {
      await withoutGym('dip', 'fn-1');
      // As the import writes it.
      const row = { id: `eg|dip|${HOME.id}`, exercise_id: 'dip', gym_id: HOME.id, available: 1 };
      await createStore(test.db, { now: () => 0, newId: () => 'none' }).put('exercise_gyms', row);
      expect(await nextIds()).not.toContain('dip');
      await earlier('2026-02-21', () => log('dip'), HOME.id);
      expect(await nextIds()).not.toContain('dip');
      await test.store.put('exercise_gyms', row);
      expect(await nextIds()).toContain('dip');
    });

    it.each([['Dead Hang', 'forearms', 'pull'], ['Push-Up', 'chest', 'push']] as const)(
      'is at the gym where they logged it, and only there, until it is marked as not there: an imported %s', async (name, muscle, focus) => {
        await test.store.put('exercises', { id: 'one', name, kind: 'bodyweight', everywhere: 1, primary_muscles: JSON.stringify([muscle]) });
        await withoutGym('one', 'fn-1');
        await createStore(test.db, { now: () => 0, newId: () => 'none' }).put('exercise_gyms', { exercise_id: 'one', gym_id: HOME.id, available: 1 });
        const offered = async (gymId: string | null) => {
          const [workoutId] = await test.db.all<{ id: string }>('SELECT id FROM workouts WHERE ended_at IS NULL');
          await test.store.put('workouts', { id: workoutId.id, gym_id: gymId, focus });
          const { next } = await read();
          return next.find(({ exerciseId }) => exerciseId === 'one');
        };
        const gymB = await addGym(test.store, 'Gym B', NOW);
        await chooseGym(test.store, gymA, NOW);
        expect(await offered(gymA)).toBeUndefined();
        await earlier('2026-02-21', () => log('one'));
        expect(await offered(gymA)).toMatchObject({ isHere: true, isNew: false });
        expect(await offered(gymB)).toBeUndefined();
        expect(await offered(null)).toBeUndefined();
        await test.store.hideAt('one', null, gymA);
        expect(await offered(gymA)).toBeUndefined();
      });

    it('is not one that was done in a workout without a gym, then ticked or logged at Home', async () => {
      for (const [i, one] of ['dip', 'raise'].entries()) await withoutGym(one, `fn-${i}`);
      await tick(test.store, { exerciseId: 'dip', machineId: null }, HOME.id);
      await earlier('2026-02-21', () => log('raise'), HOME.id);
      await setFocus(test.store, id, 'push', NOW);
      expect(await nextIds()).toEqual(expect.arrayContaining(['dip', 'raise']));
    });

    /** Done in a workout without a gym, as imported ones are. */
    async function withoutGym(exerciseId: string, key: string) {
      await test.store.put('workouts', { id: key, gym_id: null, date: '2026-02-20', started_at: 0, ended_at: 0 });
      await test.store.put('sets', { id: `${key}-set`, workout_id: key, exercise_id: exerciseId, position: 0, reps: 8, weight: 0, unit: 'lb' });
    }
  });

  describe('is never empty at a gym', () => {
    const FOCUSES = [null, 'push', 'pull', 'legs', 'upper', 'arms', 'core', 'full'] as const;
    let gymB: string;

    /** The library, one place where these were done twice, and a workout at a gym where nothing was. */
    const begin = async (ids: string[], place: 'home' | 'other') => {
      const db = openNodeDb();
      await migrate(db);
      test = { ...test, db, store: createStore(db, { now: () => test.clock.now, newId: () => `new-${++count}` }) };
      await test.store.seedLibrary();
      gymA = await addGym(test.store, 'Old Gym', NOW);
      gymB = await addGym(test.store, 'New Gym', NOW);
      if (place === 'home') await chooseGym(test.store, HOME.id, NOW);
      for (const date of ['2026-02-20', '2026-02-26']) await earlier(date, async () => { for (const one of ids) await log(one); }, place === 'home' ? HOME.id : gymA);
      await chooseGym(test.store, gymB, NOW);
      id = await startWorkout(test.store, NOW, ZONE);
    };

    it.each(FOCUSES)('for someone who trained only at Home: %s', async (focus) => {
      await begin(['Pushups', 'Crunches', 'Dead_Hang'], 'home');
      await setFocus(test.store, id, focus, NOW);
      const { next } = await read();
      expect(next).toHaveLength(3);
      for (const one of next) expect(one).toMatchObject({ isNew: false, isHere: true, exerciseId: expect.not.toBeOneOf(['Pushups', 'Crunches', 'Dead_Hang']) });
    });

    it.each(FOCUSES)('for the first time at another gym: %s', async (focus) => {
      const usual = ['Machine_Bench_Press', 'Wide-Grip_Lat_Pulldown', 'Leg_Press', 'Machine_Shoulder_Military_Press', 'Triceps_Pushdown', 'Machine_Bicep_Curl', 'Standing_Calf_Raises'];
      await begin(usual, 'other');
      await setFocus(test.store, id, focus, NOW);
      const { next } = await read();
      expect(next.length).toBeGreaterThan(0);
      for (const one of next.filter(({ isNew }) => !isNew)) expect(one).toMatchObject({ exerciseId: expect.toBeOneOf(usual), isHere: false });
      if (focus !== 'core') expect(next.some(({ isNew }) => !isNew)).toBe(true);
    });

    it.each(FOCUSES)('until everything of the library was marked as not there: %s', async (focus) => {
      await begin(['Barbell_Squat'], 'other');
      await setFocus(test.store, id, focus, NOW);
      const all = await test.store.candidates();
      const shown = new Set<string>();
      for (;;) {
        const { next } = await read();
        if (next.length === 0) break;
        for (const { exerciseId } of next) {
          expect(shown).not.toContain(exerciseId);
          shown.add(exerciseId);
          await test.store.hideAt(exerciseId, null, gymB);
        }
      }
      if (focus === null) expect(shown.size).toBe(all.filter(({ primary }) => primary.length > 0).length);
      expect(shown.size).toBeGreaterThan(5);
    });
  });

  describe('New', () => {
    beforeEach(async () => {
      const add = (key: string, kind: string, common: number, muscle = 'calves') => test.store.put('exercises', {
        id: key, name: key, kind, common, everywhere: kind === 'machine' ? 0 : 1, primary_muscles: JSON.stringify([muscle]),
      });
      await add('calfMachine', 'machine', 10);
      await add('calfRaise', 'dumbbell', 11);
      await add('curl', 'dumbbell', 12, 'biceps');
      // Their own ids tell which part of the shoulders and the chest these work.
      for (const [key, muscle] of [['Incline_Dumbbell_Press', 'chest'], ['Side_Lateral_Raise', 'shoulders'], ['Face_Pull', 'shoulders']]) await add(key, 'dumbbell', 20, muscle);
      await usual('2026-02-20', ['bench', 'raise', 'dip', 'squat', 'pullUp', 'plank', 'curl', 'Incline_Dumbbell_Press', 'Side_Lateral_Raise', 'Face_Pull']);
    });

    it('is last, and can be a machine that this gym is not known to have', async () => {
      const { next } = await read();
      expect(next).toHaveLength(3);
      expect(next.map(({ isNew }) => isNew)).toEqual([false, false, true]);
      expect(next[2]).toEqual({
        exerciseId: 'calfMachine', machineId: null, title: 'calfMachine', type: null, reason: 'Calves, not done yet', isNew: true, isHere: false,
      });
    });

    it('"Not at this gym" leads to the next one, and Undo back', async () => {
      const hidden = await test.store.hideAt('calfMachine', null, gymA);
      expect(await newOne()).toMatchObject({ exerciseId: 'calfRaise', isHere: true });
      const all = await test.store.hideAt('calfRaise', null, gymA);
      expect(await newOne()).toBeUndefined();
      expect((await read()).next).toHaveLength(3);
      await test.store.undoHide(all);
      await test.store.undoHide(hidden);
      expect(await newOne()).toMatchObject({ exerciseId: 'calfMachine' });
    });

    it('logged, it is at this gym, and there is no other new one in this workout', async () => {
      await test.store.remove('sets', (await test.store.everySetOf('curl'))[0].id);
      const first = (await newOne())!;
      await log(first.exerciseId);
      const { next } = await read();
      expect(next).toHaveLength(3);
      expect(next.some(({ isNew }) => isNew)).toBe(false);
      expect((await test.store.availableAt(gymA)).map((one) => one.id)).toContain(first.exerciseId);
      await endWorkout(test.store, id, test.clock.now);
      test.clock.now = at('2026-03-20 18:00');
      id = await startWorkout(test.store, test.clock.now, ZONE);
      expect(await newOne()).toBeDefined();
      expect((await newOne())!.exerciseId).not.toBe(first.exerciseId);
      await test.store.hideAt((await newOne())!.exerciseId, null, gymA);
      await setFocus(test.store, id, first.exerciseId === 'curl' ? 'arms' : 'legs', test.clock.now);
      expect((await read()).next).toContainEqual(expect.objectContaining({ exerciseId: first.exerciseId, isNew: false }));
    });

    it('takes turns from one workout to the next, and stays the same in one, also after a restart and midnight', async () => {
      await test.store.remove('sets', (await test.store.everySetOf('curl'))[0].id);
      const first = (await newOne())!.exerciseId;
      await log('bench');
      const restarted = createStore(test.db, { now: () => test.clock.now, newId: () => 'other' });
      expect((await readWorkout(restarted, id, at('2026-03-06 00:10'), ZONE))!.next.at(-1)).toMatchObject({ exerciseId: first, isNew: true });
      await endWorkout(test.store, id, test.clock.now);
      id = await startWorkout(test.store, test.clock.now + MINUTE, ZONE);
      expect((await newOne())!.exerciseId).not.toBe(first);
      expect([first, (await newOne())!.exerciseId].sort()).toEqual(['calfMachine', 'curl']);
    });

    it('is not one that was put on the list by hand, which is an ordinary one', async () => {
      await tick(test.store, { exerciseId: 'calfMachine', machineId: null }, gymA);
      await setFocus(test.store, id, 'legs', NOW);
      expect((await read()).next.map(({ exerciseId, isNew }) => [exerciseId, isNew])).toEqual([['squat', false], ['calfMachine', false]]);
    });

    it('is not there at Home', async () => {
      await chooseGym(test.store, HOME.id, NOW);
      await tick(test.store, { exerciseId: 'bench', machineId: null }, HOME.id);
      expect((await read()).next).toMatchObject([{ exerciseId: 'bench', isNew: false }]);
    });
  });
});

describe('days rested', () => {
  it('counts the whole history and this workout', async () => {
    await earlier('2024-03-05', () => log('squat'));
    await log('bench');
    const { rest } = await read();
    expect(Object.fromEntries(rest.map(({ group, days }) => [group, days])))
      .toEqual({ Legs: 730, Chest: 0, Shoulders: null, Arms: null, Back: null });
  });
});

describe('done today', () => {
  it('has a card for each exercise and machine in the order started, with every set', async () => {
    await machine('a', 'press', 'Red Press');
    await machine('b', 'press', 'Blue Press');
    await log('press', { machineId: 'a', weight: 50 });
    await log('bench', { weight: 95, reps: 12 });
    await log('press', { machineId: 'b' });
    await log('press', { machineId: 'a', weight: 60 });
    await log('plank', { weight: 0, reps: null, seconds: 45 });
    const { done } = await read();
    expect(done.map(({ title, muscles, sets }) => [title, muscles, sets.map(({ weight }) => weight)])).toEqual([
      ['Red Press', 'Chest', [50, 60]], ['bench', 'Chest, also triceps', [95]], ['Blue Press', 'Chest', [100]],
      ['plank', 'Abdominals', [0]],
    ]);
    expect(done[3].sets[0]).toMatchObject({ reps: null, seconds: 45 });
  });

  it('a record is marked, also after a set is deleted', async () => {
    await earlier('2026-03-01', () => log('bench', { weight: 100, reps: 8 }));
    await log('bench', { weight: 90, reps: 8 });
    const heavy = await log('bench', { weight: 120, reps: 8 });
    await log('bench', { weight: 110, reps: 8 });
    const marks = async () => (await read()).done[0].sets.map(({ record }) => record);
    expect(await marks()).toEqual([false, true, false]);
    await test.store.remove('sets', heavy);
    expect(await marks()).toEqual([false, true]);
  });

  it('marks nothing the first time an exercise is done, and compares a machine only with itself', async () => {
    await machine('a', 'press', 'Red Press');
    await machine('b', 'press', 'Blue Press');
    await earlier('2026-03-01', () => log('press', { machineId: 'a', weight: 50 }));
    for (const weight of [100, 120]) await log('press', { machineId: 'b', weight });
    await log('press', { machineId: 'a', weight: 60 });
    expect((await read()).done.map(({ sets }) => sets.map(({ record }) => record))).toEqual([[false, false], [true]]);
  });

  it('compares in one unit, and holds by their length', async () => {
    await earlier('2026-03-01', async () => {
      await log('bench', { weight: 100 });
      await log('plank', { weight: 0, reps: null, seconds: 40 });
    });
    await log('bench', { weight: 45, unit: 'kg' });
    await log('bench', { weight: 46, unit: 'kg' });
    await log('plank', { weight: 0, reps: null, seconds: 40 });
    await log('plank', { weight: 0, reps: null, seconds: 41 });
    expect((await read()).done.map(({ sets }) => sets.map(({ record }) => record))).toEqual([[false, true], [false, true]]);
  });

  it('a body-weight exercise has a record for more reps, and for more added weight', async () => {
    await earlier('2026-03-01', () => log('dip', { weight: 0, reps: 10 }));
    for (const [weight, reps] of [[0, 10], [0, 11], [10, 5], [10, 5]]) await log('dip', { weight, reps });
    expect((await read()).done[0].sets.map(({ record }) => record)).toEqual([false, true, true, false]);
  });

  it('earlier sets of 0 reps or 0 seconds do not make a first day', async () => {
    await earlier('2026-03-01', async () => {
      await log('bench', { reps: 0 });
      await log('plank', { weight: 0, reps: null, seconds: 0 });
    });
    for (const weight of [100, 120]) await log('bench', { weight });
    for (const seconds of [30, 40]) await log('plank', { weight: 0, reps: null, seconds });
    expect((await read()).done.map(({ sets }) => sets.map(({ record }) => record))).toEqual([[false, false], [false, false]]);
  });

  it('shows a machine exercise whose sets have no machine, without records', async () => {
    await earlier('2026-03-01', () => log('raise', { weight: 20 }));
    await log('raise', { weight: 30 });
    await log('bench');
    await test.store.put('exercises', { id: 'hang', name: 'hang', kind: 'other', measure: 'time', primary_muscles: '["forearms"]' });
    await earlier('2026-03-01', () => log('hang', { weight: 0, reps: null, seconds: 30 }));
    await log('hang', { weight: 0, reps: null, seconds: 40 });
    for (const exercise of ['raise', 'hang']) await test.store.put('exercises', { id: exercise, kind: 'machine' });
    const { done } = await read();
    expect(done.map(({ exerciseId }) => exerciseId)).toEqual(['raise', 'bench', 'hang']);
    expect(done[0].sets).toMatchObject([{ weight: 30, record: false }]);
    expect(done[2].sets).toMatchObject([{ seconds: 40, record: false }]);
    await endWorkout(test.store, id, test.clock.now + MINUTE);
    expect(await readWorkout(test.store, id, test.clock.now, ZONE)).toBeNull();
  });

  it('does not hide another error', async () => {
    await log('bench');
    const broken = { ...test.store, history: async () => { throw new Error('disk full'); } };
    await expect(readWorkout(broken, id, test.clock.now, ZONE)).rejects.toThrow('disk full');
  });

  it('is empty at first', async () => {
    expect((await read()).done).toEqual([]);
  });
});

describe('a workout in progress', () => {
  it('counts whole minutes since the start', async () => {
    expect((await read(NOW + 42 * MINUTE + 59_000)).minutes).toBe(42);
    expect((await read(NOW - MINUTE)).minutes).toBe(0);
  });

  it('reading after a restart gives the same workout', async () => {
    await earlier('2026-03-01', () => log('bench', { weight: 90 }));
    await setFocus(test.store, id, 'push', NOW);
    await log('bench');
    await log('dip', { weight: 0 });
    const before = await read();
    const restarted = createStore(test.db, { now: () => test.clock.now, newId: () => 'other' });
    expect((await restarted.openWorkout())?.id).toBe(id);
    expect(await readWorkout(restarted, id, test.clock.now, ZONE)).toEqual(before);
  });

  it('is null once it has ended, was removed or never was', async () => {
    await test.store.put('workouts', { id, ended_at: NOW });
    expect(await readWorkout(test.store, id, NOW, ZONE)).toBeNull();
    await test.store.remove('workouts', id);
    expect(await readWorkout(test.store, id, NOW, ZONE)).toBeNull();
    expect(await readWorkout(test.store, 'none', NOW, ZONE)).toBeNull();
  });
});

describe('ending', () => {
  const saved = () => test.store.get<{ ended_at: number | null; focus: Focus | null }>('workouts', id);

  it('ends one with a set now, and removes an empty one', async () => {
    await log('bench');
    await endWorkout(test.store, id, NOW + 50 * MINUTE);
    expect(await saved()).toMatchObject({ ended_at: NOW + 50 * MINUTE });
    id = await startWorkout(test.store, NOW + 60 * MINUTE, ZONE);
    await endWorkout(test.store, id, NOW + 61 * MINUTE);
    expect(await saved()).toBeNull();
  });

  it('keeps the time of one that has already ended', async () => {
    await log('bench');
    await endWorkout(test.store, id, NOW + 5 * MINUTE);
    await endWorkout(test.store, id, NOW + 6 * MINUTE);
    expect(await saved()).toMatchObject({ ended_at: NOW + 5 * MINUTE });
  });

  it('after 2 hours without a set it is no longer open, and its focus stays', async () => {
    await log('bench');
    const lastSet = test.clock.now;
    expect(await stillOpen(test.store, id, lastSet + 119 * MINUTE)).toMatchObject({ id, gym_id: gymA, last_set_at: lastSet });
    await setFocus(test.store, id, 'push', lastSet + 120 * MINUTE);
    expect(await saved()).toMatchObject({ ended_at: lastSet, focus: null });
    expect(await stillOpen(test.store, id, lastSet)).toBeNull();
    await endWorkout(test.store, id, lastSet + 130 * MINUTE);
    expect(await test.store.wasLeftOpen(id)).toBe(true);
    expect(await saved()).toMatchObject({ ended_at: lastSet });
  });

  it('says whether there is something to undo', async () => {
    await log('bench');
    expect(await endWorkout(test.store, id, NOW + 50 * MINUTE)).toBe(true);
    expect(await endWorkout(test.store, id, NOW + 50 * MINUTE)).toBe(false);
    id = await startWorkout(test.store, NOW + 60 * MINUTE, ZONE);
    expect(await endWorkout(test.store, id, NOW + 61 * MINUTE)).toBe(false);
  });

  it('undone, the workout and its rest go on as if it had never ended', async () => {
    await log('bench');
    await setFocus(test.store, id, 'push', test.clock.now);
    const before = await test.store.get<Record<string, unknown>>('workouts', id);
    const rest = await readRest(test.store);
    const now = test.clock.now + 5000;
    await endWorkout(test.store, id, now);
    await reopenWorkout(test.store, id, now + 3000);
    expect(await test.store.get('workouts', id)).toEqual({ ...before, updated_at: expect.any(Number) });
    expect(await readRest(test.store)).toEqual(rest);
    expect(await stillOpen(test.store, id, now + 3000)).toMatchObject({ id, last_set_at: test.clock.now });
  });

  it('cannot be undone beside another workout, nor long after its last set', async () => {
    await log('bench');
    const end = test.clock.now + MINUTE;
    await endWorkout(test.store, id, end);
    await expect(reopenWorkout(test.store, id, end + 120 * MINUTE)).rejects.toThrow(Refused);
    expect(await saved()).toMatchObject({ ended_at: end });
    await startWorkout(test.store, end + MINUTE, ZONE);
    await expect(reopenWorkout(test.store, id, end + MINUTE)).rejects.toThrow(Refused);
    expect(await saved()).toMatchObject({ ended_at: end });
  });
});
