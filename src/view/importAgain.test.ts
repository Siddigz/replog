// Taking an import back and bringing it again, with what the app does in between. It goes with the import.
import { beforeEach, describe, expect, it } from 'vitest';
import { convert } from '../core/units';
import { importFitnotes, readImported, removeFitnotes } from '../data/fitnotes';
import type { FitnotesData, ImportMore } from '../data/fitnotes';
import { TABLES } from '../data/schema';
import { saveBodyWeight } from './bodyWeight';
import { saveExerciseSettings } from './exerciseSettings';
import { joinMachines } from './joining';
import { deletePastSet, editPastSet, readDay } from './past';
import { removalText } from './review';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';

const NOW = at('2026-04-01 18:00');
const FILE_LB = 44;
const PRESS = 'Leg_Press';
const DUMBBELL = 'Dumbbell_Bench_Press';

const set = (id: number, exerciseId: number, date = '2026-03-02', weightLb = FILE_LB) => ({ id, exerciseId, date, weightLb, reps: 10, seconds: null });
const data: FitnotesData = {
  exercises: [
    { id: 1, name: 'Blue Press', measure: 'reps', sets: 4 }, { id: 2, name: 'Bench', measure: 'reps', sets: 2 },
    { id: 3, name: 'Odd Thing', measure: 'reps', sets: 2 }, { id: 4, name: 'Red Press', measure: 'reps', sets: 1 },
  ],
  sets: [set(1, 1), set(2, 1), set(3, 1, '2026-03-04'), set(4, 1, '2026-03-04', 60), set(5, 2), set(6, 2, '2026-03-04'), set(7, 3), set(8, 3), set(9, 4)],
  bodyWeights: [{ id: 1, date: '2026-04-01', time: '07:15:00', value: 150, unit: 'lb' }, { id: 2, date: '2026-03-02', time: '07:15:00', value: 151, unit: 'lb' }],
};
const CHOICES: Record<number, string> = { 1: PRESS, 2: DUMBBELL, 3: 'new', 4: PRESS };
const MORE: ImportMore = { own: new Map([[3, { name: 'Mine', kind: 'dumbbell', muscles: ['chest'] }]]), home: new Set([3]) };

let test: TestStore;
const fresh = async (): Promise<TestStore> => {
  const made = await openTestStore(NOW);
  await made.store.seedLibrary();
  await made.store.put('gyms', { id: 'gymA', name: 'Gym A' });
  await made.store.put('workouts', { id: 'w', gym_id: 'gymA', date: '2026-04-01', started_at: NOW });
  return made;
};
beforeEach(async () => { test = await fresh(); });

const bring = (choices = CHOICES, to = test) => importFitnotes(
  to.db, data, new Map(Object.entries(choices).map(([id, choice]) => [Number(id), choice])), ZONE, MORE);
const again = async (choices = CHOICES) => {
  await removeFitnotes(test.db);
  return bring(choices);
};
const log = (exerciseId: string, machineId: string | null, weight = 119) => test.store.logSet({
  workoutId: 'w', exerciseId, machineId, weight, unit: 'lb', reps: 8, seconds: null, suggestedReps: null,
});
const weights = async (...ids: number[]) => Promise.all(ids.map(async (id) => (await test.store.get<{ weight: number }>('sets', `fn-set-${id}`))?.weight));
const enter = (exerciseId: string, machineId: string | null, emptyWeight: number, earlierIncluded = false) =>
  saveExerciseSettings(test.store, { exerciseId, machineId, gymId: 'gymA' }, { emptyWeight, earlierIncluded });
const tables = async ({ db }: TestStore) => Object.fromEntries(
  await Promise.all(TABLES.map(async (table) => [table, await db.all(`SELECT * FROM ${table} ORDER BY id`)] as const)));
const own = ({ db }: TestStore) => db.all("SELECT * FROM sets WHERE id NOT GLOB 'fn-*' ORDER BY id");

describe('the weight without plates, after removing and importing again', () => {
  it('is in the sets of a machine that stayed, each time', async () => {
    await bring();
    await enter(PRESS, 'fn-m-1', 75);
    const id = await log(PRESS, 'fn-m-1');
    expect(await weights(1, 2, 3, 4)).toEqual([119, 119, 119, 135]);
    for (let i = 0; i < 3; i++) {
      expect(await again()).toMatchObject({ sets: 9 });
      expect(await weights(1, 2, 3, 4)).toEqual([119, 119, 119, 135]);
      expect(await test.store.get('sets', id)).toMatchObject({ weight: 119, updated_at: NOW });
    }
    // The other machine never had it.
    expect(await weights(9)).toEqual([FILE_LB]);
  });

  it('is in those of an exercise without machines', async () => {
    await bring();
    await enter(DUMBBELL, null, 10);
    expect(await weights(5, 6)).toEqual([54, 54]);
    for (let i = 0; i < 2; i++) {
      await again();
      expect(await weights(5, 6)).toEqual([54, 54]);
    }
  });

  it('is not, when the earlier sets included it', async () => {
    await bring();
    await enter(PRESS, 'fn-m-1', 5, true);
    await enter(DUMBBELL, null, 10, true);
    await log(PRESS, 'fn-m-1');
    await again();
    expect(await weights(1, 2, 3, 4, 5, 6)).toEqual([44, 44, 44, 60, 44, 44]);
  });

  it('is the one that holds then', async () => {
    await bring();
    await enter(PRESS, 'fn-m-1', 75);
    await log(PRESS, 'fn-m-1');
    await enter(PRESS, 'fn-m-1', 70);
    await again();
    expect(await weights(1, 4)).toEqual([114, 130]);
    await removeFitnotes(test.db);
    await test.store.put('machines', { id: 'fn-m-1', empty_weight: 20, empty_unit: 'kg' });
    await bring();
    expect(await weights(1)).toEqual([Math.round((44 + convert(20, 'kg', 'lb')) * 100) / 100]);
  });

  it('is also in a set that was corrected or deleted since, which comes back as in the file', async () => {
    await bring();
    await enter(PRESS, 'fn-m-1', 75);
    await log(PRESS, 'fn-m-1');
    await test.store.put('sets', { id: 'fn-set-1', weight: 125 });
    await test.store.remove('sets', 'fn-set-2');
    await again();
    expect(await weights(1, 2, 3)).toEqual([119, 119, 119]);
  });

  it('is in sets that were corrected and deleted on their past day', async () => {
    await bring();
    await enter(PRESS, 'fn-m-1', 75);
    const id = await log(PRESS, 'fn-m-1');
    const before = await test.store.get('sets', id);
    const [{ id: workoutId, exercises }] = (await readDay(test.store, { date: '2026-03-02' }, NOW, ZONE)).workouts;
    expect(exercises.find(({ machineId }) => machineId === 'fn-m-1')!.sets.map(({ id: one, weight }) => [one, weight])).toEqual([['fn-set-1', 119], ['fn-set-2', 119]]);

    expect(await editPastSet(test.store, { workoutId, setId: 'fn-set-1', weight: 125, reps: 7, seconds: null })).toBe('done');
    expect(await deletePastSet(test.store, 'fn-set-2')).toBe('done');
    const found = (await readImported(test.db))!;
    // Also the two others that the weight was added to.
    expect(found).toMatchObject({ sets: 8, changed: 3 });
    expect(removalText(found)).toContain('all 8 sets');
    expect(removalText(found)).toContain('including 3 sets you changed since');

    await again();
    expect(await weights(1, 2, 3, 4)).toEqual([119, 119, 119, 135]);
    expect(await test.store.get('sets', 'fn-set-1')).toMatchObject({ reps: 10, deleted: 0 });
    expect(await test.store.get('sets', id)).toEqual(before);
    const [day] = (await readDay(test.store, { date: '2026-03-02' }, NOW, ZONE)).workouts;
    expect(day.exercises.find(({ machineId }) => machineId === 'fn-m-1')!.sets).toHaveLength(2);
  });

  it('does not go to another exercise or machine, and is there again when the answer goes back', async () => {
    await bring();
    await enter(PRESS, 'fn-m-1', 75);
    await log(PRESS, 'fn-m-1');
    await enter(DUMBBELL, null, 10);
    await again({ ...CHOICES, 1: DUMBBELL, 2: 'Dumbbell_Flyes' });
    expect(await weights(1, 2, 3, 4, 5, 6)).toEqual([44, 44, 44, 60, 44, 44]);
    await again();
    expect(await weights(1, 2, 3, 4, 5, 6)).toEqual([119, 119, 119, 135, 54, 54]);
  });

  it('is only remembered on this phone, and no longer than needed', async () => {
    const kept = async () => (await test.db.all("SELECT key FROM local WHERE key = 'fitnotes_raised'")).length;
    await bring();
    await again();
    expect(await kept()).toBe(0);
    await enter(DUMBBELL, null, 10);
    await removeFitnotes(test.db);
    expect(await kept()).toBe(1);
    await bring();
    expect(await kept()).toBe(0);
  });
});

describe('a body weight saved over an imported one', () => {
  const shown = async () => (await test.store.list<{ id: string; date: string; value: number }>('body_weights'))
    .map(({ date, value }) => [date, value]).sort();

  it('stays, and its day is not imported again', async () => {
    await bring();
    await saveBodyWeight(test.store, { value: 160, unit: 'lb' }, NOW, ZONE);
    expect(await readImported(test.db)).toMatchObject({ bodyWeights: 1 });
    for (let i = 0; i < 2; i++) {
      await removeFitnotes(test.db);
      expect(await shown()).toEqual([['2026-04-01', 160]]);
      expect(await readImported(test.db)).toBeNull();
      expect(await bring()).toMatchObject({ bodyWeights: 1 });
      expect(await shown()).toEqual([['2026-03-02', 151], ['2026-04-01', 160]]);
      await saveBodyWeight(test.store, { value: 160, unit: 'lb' }, NOW, ZONE);
    }
  });

  it('goes for good when it was deleted', async () => {
    await bring();
    await test.store.remove('body_weights', 'fn-bw-1');
    await again();
    expect(await shown()).toEqual([['2026-03-02', 151], ['2026-04-01', 150]]);
  });
});

describe('random use between two imports', () => {
  function randomFrom(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state / 2_147_483_648;
    };
  }

  it('changes no set logged by hand, and leaves nothing of the first import', { timeout: 60_000 }, async () => {
    const first = await fresh();
    await bring(CHOICES, first);
    const once = await tables(first);
    for (let seed = 1; seed <= 30; seed++) {
      test = await fresh();
      const random = randomFrom(seed);
      const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)];
      const isByHand = seed % 2 === 0;
      const { store } = test;
      const setId = () => `fn-set-${1 + Math.floor(random() * 9)}`;
      const steps: (() => Promise<unknown>)[] = [
        () => store.put('sets', { id: setId(), weight: 100 }),
        () => store.remove('sets', setId()),
        () => enter(PRESS, pick(['fn-m-1', 'fn-m-4']), 75, random() < 0.3),
        () => joinMachines(store, { machineId: 'fn-m-4', otherId: 'fn-m-1', earlierIncluded: random() < 0.5 }),
        () => store.put('machine_gyms', { machine_id: 'fn-m-1', gym_id: 'gymA' }),
        () => store.addAt('fn-ex-3', 'gymA'),
        () => store.put('exercises', { id: 'fn-ex-3', name: 'Changed' }),
        () => store.remove('body_weights', 'fn-bw-2'),
        ...(isByHand ? [
          () => log(PRESS, pick(['fn-m-1', 'fn-m-4'])), () => log(DUMBBELL, null, 60), () => log('fn-ex-3', null, 30),
          () => enter(DUMBBELL, null, 10), () => saveBodyWeight(store, { value: 160, unit: 'lb' }, NOW, ZONE),
        ] : []),
      ];
      await bring();
      for (let i = 0; i < 3; i++) {
        for (let n = Math.floor(random() * 8); n > 0; n--) {
          test.clock.now += 1000;
          await pick(steps)();
        }
        const before = await own(test);
        await removeFitnotes(test.db);
        expect(await own(test), `seed ${seed}`).toEqual(before);
        const { sets, leftOut, there, onDeletedDay, differing } = await bring();
        expect([sets, leftOut.size, there, onDeletedDay, differing], `seed ${seed}`).toEqual([9, 0, 0, 0, 0]);
        expect(await own(test), `seed ${seed}`).toEqual(before);
        if (isByHand) continue;
        expect(await tables(test), `seed ${seed}`).toEqual(once);
      }
    }
  });
});
