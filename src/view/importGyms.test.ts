// Saying at which gyms a machine is when it is imported. Made-up data.
import { beforeEach, describe, expect, it } from 'vitest';
import { readHere, removeFitnotes } from '../data/fitnotes';
import type { FitnotesData } from '../data/fitnotes';
import { TABLES } from '../data/schema';
import { exportJson, importJson } from '../data/transfer';
import { readGym } from './gymList';
import type { Gym } from './gyms';
import { askSame, oldMachines } from './machines';
import { choicesAt } from './next';
import {
  answersFrom, hasBegun, importOne, importReviewed, listOf, readAnswers, readLibrary, saveAnswers, startOver, takeBack, toggleGym, withoutAnswer,
} from './review';
import type { Answers, Becomes, Reviewed } from './review';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';

const NOW = at('2026-04-01 18:00');
const ROW = 'Seated_Cable_Rows';
const NAMES = ['Blue Row', 'Red Row', 'Curl', 'Sled'];
const [BLUE, RED, CURL, SLED] = [1, 2, 3, 4];
const ALL = [BLUE, RED, CURL, SLED];
const data: FitnotesData = {
  exercises: NAMES.map((name, i) => ({ id: i + 1, name, measure: 'reps', sets: 2, ...(i + 1 === SLED && { home: true as const }) })),
  sets: ['2026-03-02', '2026-03-04'].flatMap((date, day) => NAMES.map((_, i) => ({ id: day * 10 + i + 1, exerciseId: i + 1, date, weightLb: 50, reps: 10, seconds: null }))),
  bodyWeights: [],
};
const keyOf = (id: number) => `${id}|${NAMES[id - 1]}|reps`;
const BECOMES: Becomes[] = [
  { to: 'library', exerciseId: ROW }, { to: 'library', exerciseId: ROW }, { to: 'library', exerciseId: 'Hammer_Curls' },
  { to: 'own', name: 'My Sled', kind: 'machine', muscles: ['quadriceps'] },
];
const answersOf = (gyms?: Record<number, string[]>, home: Record<number, boolean> = {}): Answers => ({
  becomes: Object.fromEntries(BECOMES.map((one, i) => [keyOf(i + 1), one])),
  home: Object.fromEntries(Object.entries(home).map(([id, one]) => [keyOf(Number(id)), one])),
  ...(gyms && { gyms: Object.fromEntries(Object.entries(gyms).map(([id, one]) => [keyOf(Number(id)), one])) }),
});

let test: TestStore;
const fresh = async (): Promise<TestStore> => {
  const made = await openTestStore(NOW);
  await made.store.seedLibrary();
  for (const [id, name] of [['a', 'Gym A'], ['b', 'Gym B'], ['c', 'Gym C']]) await made.store.put('gyms', { id, name });
  return made;
};
beforeEach(async () => { test = await fresh(); });

const gyms = () => test.store.list<Gym>('gyms');
const one = async (id: number, answers: Answers, to = test) => importOne(to.db, data, await readLibrary(to.store), answers, id, ZONE);
const rest = async (answers: Answers, to = test) => importReviewed(to.db, data, await readLibrary(to.store), answers, ZONE);
const rows = async (answers: Answers): Promise<Reviewed[]> =>
  listOf(data, await readLibrary(test.store), answers, '2026-04-01', await readHere(test.db, data), await gyms());
const row = async (id: number, answers: Answers) => (await rows(answers)).find((each) => each.id === id)!;
const tables = async ({ db } = test) => Object.fromEntries(await Promise.all(
  TABLES.map(async (table) => [table, await db.all(`SELECT * FROM ${table} ORDER BY id`)] as const)));
const links = async (table: 'machine_gyms' | 'exercise_gyms') =>
  (await test.db.all<{ id: string }>(`SELECT id FROM ${table} WHERE deleted = 0${table === 'exercise_gyms' ? ' AND available = 1' : ''} ORDER BY id`)).map(({ id }) => id);
const isOn = async (gymId: string, machineId = 'fn-m-1') =>
  (await readGym(test.store, gymId, { text: '', group: null }))?.yours.find((each) => each.machineId === machineId)?.on;
const isAt = async (gymId: string, machineId = 'fn-m-1') => (await test.store.machinesAt(ROW, gymId)).some(({ id }) => id === machineId);
const same = async (gymId: string, machineId = 'fn-m-1') => askSame(test.store, { exerciseId: ROW, machineId }, gymId, await test.store.machineNames(), 'lb');
/** Whether the row is suggested at a gym, and without "If your gym has it". */
async function suggested(gymId: string, exerciseId = ROW): Promise<'yes' | 'maybe' | 'no'> {
  const { store } = test;
  const [all, available, list, home, places] = await Promise.all([store.candidates(), store.availableAt(gymId), store.listAt(gymId), store.listAt('home'), store.placesOf()]);
  const at = choicesAt(gymId, { all, available, list, home, places });
  const has = (of: readonly { id: string }[]) => of.some(({ id }) => id === exerciseId);
  return has(at.available) ? 'yes' : has(at.unsure) ? 'maybe' : 'no';
}
const logAt = async (gymId: string, exerciseId = ROW, machineId: string | null = 'fn-m-1') => {
  const workoutId = await test.store.put('workouts', { gym_id: gymId, date: '2026-04-01', started_at: NOW, ended_at: NOW });
  return test.store.logSet({ workoutId, exerciseId, machineId, weight: 50, unit: 'lb', reps: 8, seconds: null, suggestedReps: null });
};
function orders<T>(items: T[]): T[][] {
  return items.length < 2 ? [items] : items.flatMap((item, i) => orders(items.filter((_, j) => j !== i)).map((others) => [item, ...others]));
}

describe('the question', () => {
  it('is for machines and cables, with nothing chosen, and follows what the exercise becomes', async () => {
    expect((await rows(answersOf())).map((each) => each.gyms)).toEqual([[], [], null, []]);
    const asBar = answersFrom(answersOf(), await row(BLUE, answersOf()), { becomes: { to: 'own', name: 'Bar Row', kind: 'barbell', muscles: [] } });
    expect((await row(BLUE, asBar)).gyms).toBeNull();
    const asCable = answersFrom(answersOf(), await row(CURL, answersOf()), { becomes: { to: 'own', name: 'Curl', kind: 'cable', muscles: [] } });
    expect((await row(CURL, asCable)).gyms).toEqual([]);
  });

  it('is not there without a saved gym, and then home is asked as before', async () => {
    for (const { id } of await gyms()) await test.store.remove('gyms', id);
    expect((await rows(answersOf())).map((each) => [each.gyms, each.home])).toEqual([[null, false], [null, false], [null, false], [null, true]]);
    await test.store.put('gyms', { id: 'home', name: 'Home' });
    expect((await row(BLUE, answersOf())).gyms).toBeNull();
  });

  it('takes any number, also with quick taps, and the list says them', async () => {
    const before = await row(SLED, answersOf());
    expect(before).toMatchObject({ text: 'Your own, machine', home: false });
    const answers = ['b', 'home', 'a', 'b'].reduce((now, gymId) => toggleGym(now, before, gymId), answersOf());
    expect(await row(SLED, answers)).toMatchObject({ gyms: ['home', 'a'], what: 'Your own, machine', text: 'Your own, machine, at Gym A and Home' });
    expect(hasBegun([], { becomes: {}, home: {}, gyms: { x: ['a'] } })).toBe(true);
    expect(withoutAnswer(answers, before).gyms).toEqual({});
  });

  it('keeps the answers, and reads those of version 4', async () => {
    const answers = answersOf({ [BLUE]: ['a'] });
    await saveAnswers(test.db, data, { ...answers, gyms: { ...answers.gyms, 'another file': ['b'] } });
    expect(await readAnswers(test.db, data)).toEqual(answers);
    await saveAnswers(test.db, data, answersOf(undefined, { [BLUE]: true, [RED]: false }));
    const old = await readAnswers(test.db, data);
    expect(old).toEqual(answersOf(undefined, { [BLUE]: true, [RED]: false }));
    expect((await rows(old)).map((each) => each.gyms)).toEqual([['home'], [], null, []]);
  });

  it('forgets a gym that was deleted', async () => {
    await test.store.remove('gyms', 'b');
    expect((await row(BLUE, answersOf({ [BLUE]: ['b', 'c'] }))).gyms).toEqual(['c']);
    await one(BLUE, answersOf({ [BLUE]: ['b', 'c'] }));
    expect(await links('machine_gyms')).toEqual(['mg|fn-m-1|c']);
  });
});

describe('importing it', () => {
  it('as not sure, leaves it as before: in no gym, and asked about after a set', async () => {
    await rest(answersOf());
    expect([await links('machine_gyms'), await links('exercise_gyms')]).toEqual([[], []]);
    expect((await oldMachines(test.store, ROW, 'lb', '2026-04-01')).map(({ id }) => id)).toEqual(['fn-m-1', 'fn-m-2']);
    expect([await suggested('a'), await suggested('b')]).toEqual(['maybe', 'maybe']);
  });

  it('puts it at one gym, where nothing is asked, and it can still be suggested at the others', async () => {
    await one(BLUE, answersOf({ [BLUE]: ['a'] }));
    expect([await links('machine_gyms'), await links('exercise_gyms')]).toEqual([['mg|fn-m-1|a'], [`eg|${ROW}|a`]]);
    expect([await isOn('a'), await isOn('b')]).toEqual([true, false]);
    expect(await same('a')).toBeNull();
    expect(await same('b')).toMatchObject({ gym: 'Gym A' });
    expect(await oldMachines(test.store, ROW, 'lb', '2026-04-01')).toEqual([]);
    expect([await suggested('a'), await suggested('b'), await suggested('home')]).toEqual(['yes', 'maybe', 'no']);
    // Where a set was done is not known.
    expect(await test.db.all('SELECT DISTINCT gym_id FROM workouts')).toEqual([{ gym_id: null }]);
  });

  it('puts it at two, and the other one apart', async () => {
    await rest(answersOf({ [BLUE]: ['a', 'b'], [RED]: ['b'] }));
    expect((await test.store.machinesAt(ROW, 'a')).map(({ id }) => id)).toEqual(['fn-m-1']);
    expect((await test.store.machinesAt(ROW, 'b')).map(({ id }) => id)).toEqual(['fn-m-1', 'fn-m-2']);
    expect(await same('c')).toMatchObject({ gym: 'Gym A and Gym B' });
  });

  it('at Home alone can still be suggested at a gym, as one switched on there is, and with a gym it is at both', async () => {
    await one(BLUE, answersOf({ [BLUE]: ['home'] }));
    expect([await suggested('home'), await suggested('a')]).toEqual(['yes', 'maybe']);
    expect(await same('a')).toMatchObject({ gym: 'Home' });
    test = await fresh();
    await one(BLUE, answersOf({ [BLUE]: ['home', 'a'] }));
    expect([await suggested('home'), await suggested('a'), await suggested('b')]).toEqual(['yes', 'yes', 'maybe']);
  });

  it('counts also where the exercise was hidden before', async () => {
    await test.store.hideAt(ROW, null, 'a');
    await one(BLUE, answersOf({ [BLUE]: ['a'] }));
    expect(await isOn('a')).toBe(true);
    await takeBack(test.db, data, answersOf({ [BLUE]: ['a'] }), BLUE);
    expect(await links('exercise_gyms')).toEqual([]);
  });

  it('wins over an older "not at this gym" also after a restore, and taken back leaves that', async () => {
    const answers = answersOf({ [BLUE]: ['a', 'home'], [RED]: ['a'] });
    for (const gymId of ['a', 'home']) await test.store.hideAt(ROW, null, gymId);
    const old = await exportJson(test.db);
    await one(BLUE, answers);
    await importJson(test.db, old);
    expect([await isOn('a'), await isAt('home'), await suggested('a'), await suggested('home')]).toEqual([true, true, 'yes', 'yes']);
    await one(RED, answers);
    await takeBack(test.db, data, answers, BLUE);
    expect([await links('exercise_gyms'), await suggested('a')]).toEqual([[`eg|${ROW}|a`], 'yes']);
    await takeBack(test.db, data, answers, RED);
    await importJson(test.db, old);
    expect([await links('exercise_gyms'), await suggested('a'), await suggested('home')]).toEqual([[], 'no', 'no']);
    // Again, and now a set needs it there.
    await one(BLUE, answers);
    test.clock.now = NOW + 60_000;
    await logAt('a');
    await takeBack(test.db, data, answers, BLUE);
    expect([await links('machine_gyms'), await links('exercise_gyms')]).toEqual([['mg|fn-m-1|a'], [`eg|${ROW}|a`]]);
  });

  it('wins over a machine of its own that was taken out, which is out again after', async () => {
    await one(BLUE, answersOf());
    await logAt('b');
    await test.store.hideAt(ROW, 'fn-m-1', 'b');
    const answers = answersOf({ [BLUE]: ['b'] });
    await takeBack(test.db, data, answers, BLUE);
    const old = await exportJson(test.db);
    await one(BLUE, answers);
    await importJson(test.db, old);
    expect(await isOn('b')).toBe(true);
    await takeBack(test.db, data, answers, BLUE);
    expect([await isOn('b'), await suggested('b')]).toEqual([false, 'no']);
  });

  it('leaves one that version 4 put at Home there, when another for the same exercise comes', async () => {
    const answers = answersOf({ [RED]: ['a'] }, { [BLUE]: true });
    for (const { id } of await gyms()) await test.store.remove('gyms', id);
    await one(BLUE, answers);
    for (const id of ['a', 'b']) await test.store.put('gyms', { id, name: `Gym ${id}` });
    expect([await suggested('home'), await suggested('b')]).toEqual(['yes', 'no']);
    await one(RED, answers);
    expect([await suggested('home'), await isAt('home'), await isAt('home', 'fn-m-2'), await isOn('a', 'fn-m-2')]).toEqual(['yes', true, false, true]);
    await takeBack(test.db, data, answers, RED);
    expect([await suggested('home'), await links('machine_gyms')]).toEqual(['yes', ['mg|fn-m-1|home']]);
    await takeBack(test.db, data, answers, BLUE);
    expect([await links('machine_gyms'), await links('exercise_gyms')]).toEqual([[], []]);
  });

  it('leaves a place the owner switched off since, when a newer file has more', async () => {
    const answers = answersOf({ [BLUE]: ['a', 'b'] });
    await one(BLUE, answers);
    await test.store.hideAt(ROW, 'fn-m-1', 'a');
    const more = { ...data, sets: [...data.sets, { ...data.sets[0], id: 99, date: '2026-03-20' }] };
    expect((await importOne(test.db, more, await readLibrary(test.store), answers, BLUE, ZONE)).sets).toBe(1);
    expect(await links('machine_gyms')).toEqual(['mg|fn-m-1|b']);
  });
});

const PLACES: Record<number, string[]>[] = [
  { [BLUE]: ['a', 'b'], [RED]: ['b', 'home'], [SLED]: ['home'] }, { [BLUE]: ['home'], [RED]: ['home'] }, { [BLUE]: ['home'] }, { [BLUE]: ['home', 'a'], [RED]: ['home'] },
];

describe('any order', () => {
  it('gives the same rows, and taking some back is as if they had never come', { timeout: 120_000 }, async () => {
    for (const places of PLACES) {
      const answers = answersOf(places);
      test = await fresh();
      await rest(answers);
      const once = await tables();
      for (const order of orders(ALL)) {
        test = await fresh();
        for (const id of order) await one(id, answers);
        expect(await tables(), `${JSON.stringify(places)} in order ${order.join()}`).toEqual(once);
        const gone = order.slice(0, 2);
        for (const id of gone) await takeBack(test.db, data, answers, id);
        const never = await fresh();
        for (const id of ALL) if (!gone.includes(id)) await one(id, answers, never);
        expect(await tables(), `${JSON.stringify(places)} without ${gone.join()}`).toEqual(await tables(never));
      }
    }
  });
});

describe('taking it back', () => {
  const answers = answersOf({ [BLUE]: ['a', 'b', 'home'], [RED]: ['b'], [SLED]: ['c'] });
  const ways: [string, () => Promise<unknown>][] = [
    ['one by one', async () => { for (const id of ALL) await takeBack(test.db, data, answers, id); }],
    ['starting over', () => startOver(test.db, data)],
    ['removing the import', () => removeFitnotes(test.db)],
  ];

  it.each(ways)('takes the places away: %s', async (_, work) => {
    const before = await tables();
    await rest(answers);
    await work();
    expect(await tables()).toEqual(before);
  });

  it.each(ways)('keeps what a set or a switch put there: %s', async (_, work) => {
    await rest(answers);
    await logAt('a');
    // Off and on again is by hand.
    await test.store.hideAt(ROW, 'fn-m-1', 'b');
    await test.store.put('machine_gyms', { machine_id: 'fn-m-1', gym_id: 'b' });
    await test.store.put('exercise_gyms', { exercise_id: ROW, gym_id: 'b', available: 1 });
    await work();
    expect(await links('machine_gyms')).toEqual(['mg|fn-m-1|a', 'mg|fn-m-1|b']);
    expect(await links('exercise_gyms')).toEqual([`eg|${ROW}|a`, `eg|${ROW}|b`]);
    expect([await isOn('a'), await isOn('b')]).toEqual([true, true]);
    // What stays is not from an import any more.
    await removeFitnotes(test.db);
    expect(await links('machine_gyms')).toEqual(['mg|fn-m-1|a', 'mg|fn-m-1|b']);
  });

  it('keeps the exercise where another machine of the owner is', async () => {
    await one(BLUE, answersOf({ [BLUE]: ['a', 'home'] }));
    for (const gymId of ['a', 'home']) await test.store.put('machine_gyms', { machine_id: await test.store.put('machines', { id: 'own', exercise_id: ROW, name: 'Own' }), gym_id: gymId });
    await takeBack(test.db, data, answersOf({ [BLUE]: ['a', 'home'] }), BLUE);
    expect(await links('exercise_gyms')).toEqual([`eg|${ROW}|a`, `eg|${ROW}|home`]);
  });

});
