// Exercises without a machine that are done at a gym, at home or at both, when they are imported. Made-up data.
import { beforeEach, describe, expect, it } from 'vitest';
import { readHere, removeFitnotes } from '../data/fitnotes';
import type { FitnotesData } from '../data/fitnotes';
import { TABLES } from '../data/schema';
import type { Gym } from './gyms';
import { choicesAt } from './next';
import { untick } from './gymList';
import { newBefore, readPlaces, switchPlace } from './places';
import { answersFrom, importOne, importReviewed, listOf, nothingYet, readAnswers, readLibrary, saveAnswers, startOver, takeBack, togglePlace } from './review';
import type { Answers, AtHome } from './review';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';

const NOW = at('2026-04-01 18:00');
const HANG = 'Dead_Hang';
const NAMES = ['Dead Hang', 'Bar Hang', 'Long Hang', 'Push Ups'];
const [DEAD, BAR, LONG, PUSH] = [1, 2, 3, 4];
const ALL = [DEAD, BAR, LONG, PUSH];
const data: FitnotesData = {
  exercises: NAMES.map((name, i) => ({ id: i + 1, name, measure: i + 1 === PUSH ? 'reps' : 'time', sets: 2 })),
  sets: ['2026-03-02', '2026-03-04'].flatMap((date, day) => NAMES.map((_, i) => ({
    id: day * 10 + i + 1, exerciseId: i + 1, date, weightLb: 0, ...(i + 1 === PUSH ? { reps: 10, seconds: null } : { reps: null, seconds: 40 }),
  }))),
  bodyWeights: [],
};
const keyOf = (id: number) => `${id}|${NAMES[id - 1]}|${data.exercises[id - 1].measure}`;
/** The first three are all a Dead Hang. */
const answersOf = (home: Record<number, AtHome> = {}): Answers => ({
  becomes: Object.fromEntries(ALL.map((id) => [keyOf(id), { to: 'library', exerciseId: id === PUSH ? 'Pushups' : HANG }])),
  home: Object.fromEntries(Object.entries(home).map(([id, one]) => [keyOf(Number(id)), one])),
});

let test: TestStore;
const fresh = async (): Promise<TestStore> => {
  const made = await openTestStore(NOW);
  await made.store.seedLibrary();
  for (const [id, name] of [['a', 'Gym A'], ['b', 'Gym B']]) await made.store.put('gyms', { id, name });
  return made;
};
beforeEach(async () => { test = await fresh(); });

const one = async (id: number, answers: Answers, to = test, file = data) => importOne(to.db, file, await readLibrary(to.store), answers, id, ZONE);
const rest = async (answers: Answers, to = test) => importReviewed(to.db, data, await readLibrary(to.store), answers, ZONE);
const back = (id: number, answers: Answers) => takeBack(test.db, data, answers, id);
const row = async (id: number, answers: Answers) => listOf(data, await readLibrary(test.store), answers, '2026-04-01', await readHere(test.db, data), await test.store.list<Gym>('gyms'))
  .find((each) => each.id === id)!;
const tables = async ({ db } = test) => Object.fromEntries(await Promise.all(
  TABLES.map(async (table) => [table, await db.all(`SELECT * FROM ${table} ORDER BY id`)] as const)));
const links = () => test.db.all('SELECT id, updated_at, available FROM exercise_gyms WHERE deleted = 0 ORDER BY id');
/** Where it is suggested. */
async function suggested(exerciseId = HANG): Promise<string[]> {
  const { store } = test;
  const [all, home, places] = await Promise.all([store.candidates(), store.listAt('home'), store.placesOf()]);
  const found = await Promise.all(['a', 'b', 'home'].map(async (gymId) => {
    const { available } = choicesAt(gymId, { all, available: await store.availableAt(gymId), list: await store.listAt(gymId), home, places });
    return available.some(({ id }) => id === exerciseId) ? [gymId] : [];
  }));
  return found.flat();
}
const of = (exerciseId = HANG) => ({ exerciseId, machineId: null, gymId: 'a' });
/** What its settings say. */
const switches = async (exerciseId = HANG) => (await readPlaces(test.store, of(exerciseId))).all.flatMap(({ id, on }) => (on ? [id] : []));
const turn = (gymId: string, on: boolean) => switchPlace(test.store, of(), gymId, on);
const logAt = async (gymId: string) => {
  const workoutId = await test.store.put('workouts', { gym_id: gymId, date: '2026-04-01', started_at: NOW, ended_at: NOW });
  return test.store.logSet({ workoutId, exerciseId: HANG, machineId: null, weight: 0, unit: 'lb', reps: null, seconds: 30, suggestedReps: null });
};
function orders<T>(items: T[]): T[][] {
  return items.length < 2 ? [items] : items.flatMap((item, i) => orders(items.filter((_, j) => j !== i)).map((others) => [item, ...others]));
}

describe('the choice', () => {
  it('can be both, and one always stays, also with quick taps', async () => {
    const before = await row(DEAD, answersOf());
    const after = (...places: ('gym' | 'home')[]) => places.reduce((now, place) => togglePlace(now, before, place), answersOf()).home[before.key];
    expect(before).toMatchObject({ home: false, both: false });
    expect([after('gym'), after('home'), after('home', 'gym'), after('home', 'gym', 'home'), after('home', 'gym', 'gym'), after('home', 'home')])
      .toEqual([undefined, 'both', true, true, 'both', false]);
  });

  it('starts with what is guessed', async () => {
    const guessed = { ...(await row(DEAD, answersOf())), home: true };
    expect(togglePlace(nothingYet, guessed, 'gym').home).toEqual({ [guessed.key]: 'both' });
    expect(togglePlace(nothingYet, guessed, 'home').home).toEqual({});
  });

  it('is said in the list', async () => {
    const texts = await Promise.all([false, true, 'both' as const].map(async (home) => (await row(DEAD, answersOf({ [DEAD]: home }))).text));
    expect(texts).toEqual(['Gym', 'Home', 'Gym and home']);
    const mine = answersFrom(answersOf({ [DEAD]: 'both' }), await row(DEAD, answersOf()), { becomes: { to: 'own', name: 'My Hang', kind: 'bodyweight', muscles: [] } });
    expect(await row(DEAD, mine)).toMatchObject({ text: 'Your own, gym and home', what: 'Your own' });
  });

  it('is kept, with what earlier versions saved', async () => {
    const answers = answersOf({ [DEAD]: 'both', [BAR]: true, [LONG]: false });
    await saveAnswers(test.db, data, answers);
    expect(await readAnswers(test.db, data)).toEqual(answers);
    expect([await row(BAR, answers), await row(LONG, answers)]).toMatchObject([{ home: true, both: false }, { home: false, both: false }]);
  });

  it('counts as Home for a machine, once there is a gym to choose', async () => {
    const asMachine = answersFrom(answersOf({ [DEAD]: 'both' }), await row(DEAD, answersOf()), { becomes: { to: 'own', name: 'Hang Machine', kind: 'machine', muscles: [] } });
    expect(await row(DEAD, asMachine)).toMatchObject({ gyms: ['home'], home: false, both: false });
  });
});

describe('after importing', () => {
  it.each<[AtHome, string[]]>([[false, ['a', 'b']], [true, ['home']], ['both', ['a', 'b', 'home']]])(
    'as %s is suggested there, and its settings say the same', async (home, places) => {
      await one(DEAD, answersOf({ [DEAD]: home }));
      expect([await suggested(), await switches()]).toEqual([places, places]);
    });

  it('a machine at both without a saved gym is at Home itself, and goes from there with the import', async () => {
    for (const id of ['a', 'b']) await test.store.remove('gyms', id);
    const before = await tables();
    const answers = answersFrom(answersOf({ [DEAD]: 'both' }), await row(DEAD, answersOf()), { becomes: { to: 'own', name: 'Hang Machine', kind: 'machine', muscles: [] } });
    expect((await row(DEAD, answers)).both).toBe(true);
    await one(DEAD, answers);
    expect((await test.store.machinesAt('fn-ex-1', 'home')).map(({ id }) => id)).toEqual(['fn-m-1']);
    expect([...(await test.store.listAt('home')).imported]).toEqual([]);
    await back(DEAD, answers);
    expect(await tables()).toEqual(before);
  });

  it.each<[AtHome, AtHome]>([[true, false], [false, true], ['both', false], ['both', true], [false, 'both'], [true, 'both']])(
    'two that become the same are wherever one of them is: %s and %s', async (first, second) => {
      const answers = answersOf({ [DEAD]: first, [BAR]: second });
      await one(DEAD, answers);
      await one(BAR, answers);
      expect([await suggested(), await switches()]).toEqual([['a', 'b', 'home'], ['a', 'b', 'home']]);
    });

  it('one without an answer any more stays where it was put', async () => {
    await one(DEAD, answersOf({ [DEAD]: 'both' }));
    await rest(answersOf());
    expect(await suggested()).toEqual(['a', 'b', 'home']);
  });

  it('one that comes from another app hides nothing', async () => {
    await one(DEAD, answersOf());
    const strong: FitnotesData = { ...data, from: 'strong' };
    await one(DEAD, answersOf({ [DEAD]: true }), test, strong);
    expect(await suggested()).toEqual(['a', 'b', 'home']);
    await takeBack(test.db, strong, answersOf({ [DEAD]: true }), DEAD);
    expect(await suggested()).toEqual(expect.arrayContaining(['a', 'b']));
  });
});

const HOMES: Record<number, AtHome>[] = [
  { [DEAD]: 'both', [BAR]: true, [PUSH]: 'both' }, { [DEAD]: 'both' }, { [DEAD]: true, [BAR]: true, [LONG]: 'both', [PUSH]: true }, { [DEAD]: true }, { [DEAD]: true, [BAR]: true, [LONG]: true },
];

it('any order gives the same rows, and taking some back is as if they had never come', { timeout: 120_000 }, async () => {
  for (const home of HOMES) {
    const answers = answersOf(home);
    test = await fresh();
    await rest(answers);
    const once = await tables();
    for (const order of orders(ALL)) {
      test = await fresh();
      for (const id of order) await one(id, answers);
      expect(await tables(), `${JSON.stringify(home)} in order ${order.join()}`).toEqual(once);
      const gone = order.slice(0, 2);
      for (const id of gone) await back(id, answers);
      const never = await fresh();
      for (const id of ALL) if (!gone.includes(id)) await one(id, answers, never);
      expect(await tables(), `${JSON.stringify(home)} without ${gone.join()}`).toEqual(await tables(never));
    }
  }
});

describe('taking it back', () => {
  const answers = answersOf({ [DEAD]: 'both', [PUSH]: 'both' });
  const ways: [string, () => Promise<unknown>][] = [
    ['one by one', async () => { for (const id of ALL) await back(id, answers); }],
    ['starting over', () => startOver(test.db, data)],
    ['removing the import', () => removeFitnotes(test.db)],
  ];

  it.each(ways)('takes it off the list of Home: %s', async (_, work) => {
    const before = await tables();
    await rest(answers);
    await work();
    expect(await tables()).toEqual(before);
  });

  it.each(ways)('leaves it there when a set was logged there, or it was switched on: %s', async (_, work) => {
    await rest(answers);
    await logAt('home');
    await work();
    expect(await links()).toMatchObject([{ id: `eg|${HANG}|home`, available: 1 }]);

    test = await fresh();
    await rest(answers);
    await turn('home', false);
    await turn('home', true);
    await work();
    expect(await links()).toMatchObject([{ id: `eg|${HANG}|home`, available: 1 }]);
  });

  it('leaves Home while another one is there, only there or at both', async () => {
    const shared = answersOf({ [DEAD]: 'both', [BAR]: true });
    await one(DEAD, shared);
    await one(BAR, shared);
    await back(DEAD, shared);
    expect(await suggested()).toEqual(['home']);
    await one(DEAD, shared);
    await back(BAR, shared);
    expect(await suggested()).toEqual(['a', 'b', 'home']);
  });
});

describe('the switches of one that is imported', () => {
  it('as Gym puts it at Home too, and leaves the gyms', async () => {
    await one(DEAD, answersOf());
    await turn('home', true);
    expect([await suggested(), await switches()]).toEqual([['a', 'b', 'home'], ['a', 'b', 'home']]);
    await turn('home', false);
    expect([await suggested(), await switches()]).toEqual([['a', 'b'], ['a', 'b']]);
  });

  it('as only Home put it at each gym, and off again', async () => {
    await one(DEAD, answersOf({ [DEAD]: true }));
    await turn('a', true);
    expect([await suggested(), await switches()]).toEqual([['a', 'home'], ['a', 'home']]);
    await turn('b', true);
    expect([await suggested(), await switches()]).toEqual([['a', 'b', 'home'], ['a', 'b', 'home']]);
    await turn('a', false);
    expect([await suggested(), await switches()]).toEqual([['b', 'home'], ['b', 'home']]);
    // Undone within the same settings, it is as it was.
    test = await fresh();
    await one(DEAD, answersOf({ [DEAD]: true }));
    const old = await links();
    const before = newBefore(null);
    await switchPlace(test.store, of(), 'a', true, before);
    await switchPlace(test.store, of(), 'a', false, before);
    expect([await switches(), await links()]).toEqual([['home'], old]);
  });

  it('as only Home says a gym where it was done since', async () => {
    await one(DEAD, answersOf({ [DEAD]: true }));
    await logAt('b');
    expect([await suggested(), await switches()]).toEqual([['b', 'home'], ['b', 'home']]);
  });

  it('as only Home says the same at the other gyms after Home is switched off', async () => {
    await one(DEAD, answersOf({ [DEAD]: true }));
    await turn('a', true);
    await turn('home', false);
    expect([await suggested(), await switches()]).toEqual([['a'], ['a']]);
    await turn('a', false);
    expect([await suggested(), await switches()]).toEqual([[], []]);

    // With no gym on, it is at every gym, as any that was never at Home.
    test = await fresh();
    await one(DEAD, answersOf({ [DEAD]: true }));
    await turn('home', false);
    expect([await suggested(), await switches()]).toEqual([['a', 'b'], ['a', 'b']]);
  });

  it('as only Home has Home off and on again without a trace', async () => {
    for (const isAtA of [false, true]) {
      test = await fresh();
      await one(DEAD, answersOf({ [DEAD]: true }));
      if (isAtA) await turn('a', true);
      const [old, before] = [await links(), newBefore(null)];
      for (let time = 0; time < 2; time++) {
        await switchPlace(test.store, of(), 'home', false, before);
        await switchPlace(test.store, of(), 'home', true, before);
        expect([await links(), await switches()]).toEqual([old, isAtA ? ['a', 'home'] : ['home']]);
      }
    }
  });

  it('as only Home keeps a gym off that was switched on and off around it', async () => {
    await one(DEAD, answersOf({ [DEAD]: true }));
    const before = newBefore(null);
    const change = async (gymId: string, on: boolean) => {
      await switchPlace(test.store, of(), gymId, on, before);
      return switches();
    };
    expect(await change('a', true)).toEqual(['a', 'home']);
    expect(await change('home', false)).toEqual(['a']);
    expect(await change('a', false)).toEqual([]);
    expect(await change('home', true)).toEqual(['home']);
    expect(await change('b', true)).toEqual(['b', 'home']);
  });

  it('as only Home says the same after the list of Home, and its Undo', async () => {
    await one(DEAD, answersOf({ [DEAD]: true }));
    await turn('a', true);
    const old = await links();
    const hidden = await untick(test.store, { exerciseId: HANG, machineId: null }, 'home');
    expect([await suggested(), await switches()]).toEqual([['a'], ['a']]);
    await test.store.undoHide(hidden);
    expect([await links(), await switches()]).toEqual([old, ['a', 'home']]);
  });

  it('keeps the other gyms off after Undo when the online backup may have it', async () => {
    await one(DEAD, answersOf({ [DEAD]: true }));
    await turn('a', true);
    await test.db.run("INSERT INTO local (key, value) VALUES ('waiting_since', '1')");
    await test.store.undoHide(await untick(test.store, { exerciseId: HANG, machineId: null }, 'home'));
    expect([await suggested(), await switches()]).toEqual([['a', 'home'], ['a', 'home']]);
    expect((await links()).every((link) => (link as { updated_at: number }).updated_at >= 1000)).toBe(true);
  });
});

describe('Home that was switched off by hand before', () => {
  const off = async () => {
    await turn('home', true);
    await turn('home', false);
  };
  const over = () => test.db.all("SELECT value FROM local WHERE key = 'fitnotes_placed_over'");

  it.each<[AtHome, string[]]>([[false, ['a', 'b']], [true, ['home']], ['both', ['a', 'b', 'home']]])('gives way to the answer %s', async (home, places) => {
    await off();
    await one(DEAD, answersOf({ [DEAD]: home }));
    expect([await suggested(), await switches()]).toEqual([places, places]);
    await back(DEAD, answersOf({ [DEAD]: home }));
    expect([await suggested(), await switches(), await over()]).toEqual([['a', 'b'], ['a', 'b'], []]);
  });

  it('stays off after a guess, and when it was switched off after the import', async () => {
    const guessed: FitnotesData = { ...data, exercises: data.exercises.map((exercise) => ({ ...exercise, home: true })) };
    await off();
    expect((await row(DEAD, answersOf())).home).toBe(false);
    await one(DEAD, answersOf(), test, guessed);
    expect(await switches()).toEqual(['a', 'b']);

    test = await fresh();
    await one(DEAD, answersOf({ [DEAD]: 'both' }));
    await turn('home', false);
    await one(DEAD, answersOf({ [DEAD]: 'both' }), test, { ...data, sets: [...data.sets, { ...data.sets[0], id: 99, date: '2026-03-06' }] });
    expect(await switches()).toEqual(['a', 'b']);
  });

  it('comes back when nothing that is left was at home', async () => {
    const answers = answersOf({ [DEAD]: 'both' });
    await off();
    const old = await links();
    await one(BAR, answers);
    await one(DEAD, answers);
    expect(await switches()).toEqual(['a', 'b', 'home']);
    await back(DEAD, answers);
    expect([await switches(), (await links()).length, await over()]).toEqual([['a', 'b'], old.length, []]);
  });

  it('gives the same in any order, and after taking some back', { timeout: 120_000 }, async () => {
    for (const home of HOMES) {
      const answers = answersOf(home);
      const state = async () => [await suggested(), await switches(), await links(), await over()];
      test = await fresh();
      await off();
      await rest(answers);
      const once = await state();
      for (const order of orders([DEAD, BAR, LONG])) {
        test = await fresh();
        await off();
        for (const id of order) await one(id, answers);
        await one(PUSH, answers);
        expect(await state(), `${JSON.stringify(home)} in order ${order.join()}`).toEqual(once);
        await back(order[0], answers);
        const now = await state();
        test = await fresh();
        await off();
        for (const id of [...order.slice(1), PUSH]) await one(id, answers);
        expect(now.slice(0, 2), `${JSON.stringify(home)} without ${order[0]}`).toEqual((await state()).slice(0, 2));
      }
    }
  });

  it('can be switched off and on again after the answer, without a trace', async () => {
    await off();
    await one(DEAD, answersOf({ [DEAD]: true }));
    const [old, before] = [await links(), newBefore(null)];
    await switchPlace(test.store, of(), 'home', false, before);
    await switchPlace(test.store, of(), 'home', true, before);
    expect([await links(), await switches()]).toEqual([old, ['home']]);
  });
});
