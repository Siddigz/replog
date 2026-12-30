import { beforeEach, describe, expect, it } from 'vitest';
import { readExercise } from './exercise';
import { addMachine, closestTypes, inOrder, machineTypes, readGym, rowText, tick, untick } from './gymList';
import type { GymRow } from './gymList';
import { addGym, chooseGym, deleteGym } from './gyms';
import { startWorkout } from './home';
import { joinMachines } from './joining';
import { logNext } from './logging';
import { UNNAMED, answerSame, sameTitle } from './machines';
import { Refused } from './refused';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';

const NOW = at('2026-03-05 18:00');

let test: TestStore;
let gymA: string;
let gymB: string;

const list = async (gymId: string, text = '', group: Parameters<typeof readGym>[2]['group'] = null) =>
  (await readGym(test.store, gymId, { text, group }))!;
const lines = (rows: GymRow[]) => rows.map((row) => [row.title, rowText(row), row.on]);
const find = async (gymId: string, title: string, text = ''): Promise<GymRow> => {
  const { yours, others } = await list(gymId, text);
  const row = [...yours, ...others].find((one) => one.title === title);
  if (!row) throw new Error(`No row ${title}`);
  return row;
};
const machines = async () => (await test.store.list<{ id: string; name: string | null }>('machines'));

async function machine(id: string, name: string | null, gymId: string | null, more = {}): Promise<void> {
  await test.store.put('machines', { id, exercise_id: 'press', name, ...more });
  if (gymId === null) return;
  await test.store.put('machine_gyms', { machine_id: id, gym_id: gymId });
  await test.store.put('exercise_gyms', { exercise_id: 'press', gym_id: gymId, available: 1 });
}

async function earlier(date: string, machineId: string, weights: number[]): Promise<void> {
  const time = at(`${date} 18:00`);
  const workoutId = await test.store.put('workouts', { date, started_at: time, ended_at: time });
  for (const [position, weight] of weights.entries()) {
    await test.store.put('sets', {
      workout_id: workoutId, exercise_id: 'press', machine_id: machineId, position, weight, unit: 'lb', reps: 10, logged_at: time,
    });
  }
}

/** The exercise screen in a new workout at a gym. */
async function screen(gymId: string, machineId: string | null) {
  await chooseGym(test.store, gymId, NOW);
  const workoutId = await startWorkout(test.store, NOW, ZONE);
  return (await readExercise(test.store, { exerciseId: 'press', machineId, workoutId }, NOW, ZONE))!;
}

beforeEach(async () => {
  test = await openTestStore(NOW);
  const exercise = (id: string, name: string, kind: string, primary: string[], common: number) => test.store.put('exercises', {
    id, name, kind, common, everywhere: kind === 'machine' || kind === 'cable' ? 0 : 1, primary_muscles: JSON.stringify(primary),
  });
  await exercise('bench', 'Bench', 'barbell', ['chest'], 1);
  await exercise('press', 'Machine Chest Press', 'machine', ['chest'], 3);
  await exercise('row', 'Cable Row', 'cable', ['middle back'], 2);
  await exercise('hip', 'Hip Abductor', 'machine', ['abductors'], 4);
  gymA = await addGym(test.store, 'Gym A', NOW);
  gymB = await addGym(test.store, 'Gym B', NOW);
});

describe('the list of a gym', () => {
  it('has the common machines when the owner has none, without free weights', async () => {
    const { name, yours, others } = await list(gymA);
    expect([name, yours]).toEqual(['Gym A', []]);
    expect(lines(others)).toEqual([
      ['Cable Row', 'Middle back', false], ['Machine Chest Press', 'Chest', false], ['Hip Abductor', 'Abductors', false],
    ]);
  });

  it('has the own machines first, the ticked ones before the others and by name, with their type and where they are', async () => {
    await machine('m', 'Red Press', gymA);
    await machine('n', 'Blue Press', gymB);
    await machine('fn-m-1', 'Old Press', null);
    await machine('o', 'Lost Press', null);
    const { yours, others } = await list(gymA);
    expect(lines(yours)).toEqual([
      ['Red Press', 'Machine Chest Press', true], ['Blue Press', 'Machine Chest Press, at Gym B', false],
      ['Lost Press', 'Machine Chest Press', false], ['Old Press', 'Machine Chest Press, from FitNotes', false],
    ]);
    expect(yours[1].elsewhere).toEqual(['Gym B']);
    // Its type is there by its machines.
    expect(others.map(({ title }) => title)).toEqual(['Cable Row', 'Hip Abductor']);
  });

  it('is null for a gym that is gone', async () => {
    await deleteGym(test.store, gymA, NOW);
    expect(await readGym(test.store, gymA, { text: '', group: null })).toBeNull();
  });

  it('can be searched, which finds free weights too', async () => {
    await machine('m', 'Iso-Lateral', gymA);
    expect((await list(gymA, 'iso lateral')).yours.map(({ title }) => title)).toEqual(['Iso-Lateral']);
    expect((await list(gymA, 'chest press')).yours.map(({ title }) => title)).toEqual(['Iso-Lateral']);
    expect(lines((await list(gymA, 'ben')).others)).toEqual([['Bench', 'Chest', true]]);
    expect(await list(gymA, 'zzz')).toMatchObject({ yours: [], others: [] });
  });

  it('can be filtered by body part', async () => {
    await machine('m', 'Red Press', gymA);
    expect((await list(gymA, '', 'Chest')).yours).toHaveLength(1);
    expect(await list(gymA, '', 'Legs')).toMatchObject({ yours: [], others: [{ title: 'Hip Abductor' }] });
    expect((await list(gymA, 'red', 'Back')).yours).toHaveLength(0);
  });

  it('leaves out a machine whose exercise is of another kind now, or deleted', async () => {
    await machine('m', 'Red Press', gymA);
    await test.store.put('exercises', { id: 'press', kind: 'barbell' });
    expect((await list(gymA)).yours).toEqual([]);
    await test.store.put('exercises', { id: 'press', kind: 'machine' });
    await test.store.remove('exercises', 'press');
    expect((await list(gymA)).yours).toEqual([]);
  });

  it('has merged machines once, and deleted ones not', async () => {
    await machine('m', 'Red Press', gymA);
    await machine('n', 'Blue Press', gymB);
    await test.store.mergeMachines('m', 'n');
    expect(lines((await list(gymA)).yours)).toEqual([['Blue Press', 'Machine Chest Press', true]]);
    await test.store.remove('machines', 'n');
    expect((await list(gymA)).yours).toEqual([]);
  });

  it('has two machines of one name at one gym, each with its own tick', async () => {
    await machine('m', 'Red Press', gymA);
    await machine('n', 'Red Press', gymA);
    await untick(test.store, { exerciseId: 'press', machineId: 'n' }, gymA);
    expect((await list(gymA)).yours.map(({ machineId, on }) => [machineId, on])).toEqual([['m', true], ['n', false]]);
  });
});

describe('two machines with one name', () => {
  it('have what tells them apart', async () => {
    await machine('m', 'Red Press', gymA);
    await machine('n', 'red press', gymA);
    await test.store.put('machine_gyms', { machine_id: 'n', gym_id: gymB });
    await machine('o', 'Other Press', gymA);
    await earlier('2026-03-02', 'n', [100]);
    const texts = async (gymId: string) => (await list(gymId)).yours.map((row) => [row.machineId, rowText(row)]);
    expect(await texts(gymA)).toEqual([
      ['o', 'Machine Chest Press'], ['n', 'Machine Chest Press, at Gym B, last time 100 lb, 10 reps'],
      ['m', 'Machine Chest Press, no sets yet'],
    ]);
    // One alone needs nothing more.
    expect((await list(gymA, 'other')).yours.map(rowText)).toEqual(['Machine Chest Press']);
  });

  it('for a timed exercise, by the holds on each', async () => {
    await test.store.put('exercises', { id: 'press', measure: 'time' });
    for (const id of ['m', 'n', 'o', 'p']) await machine(id, 'Red Press', gymA);
    const hold = async (date: string, machineId: string, all: number[]) => {
      const time = at(`${date} 18:00`);
      const workoutId = await test.store.put('workouts', { date, started_at: time, ended_at: time });
      for (const [position, seconds] of all.entries()) {
        await test.store.put('sets', { workout_id: workoutId, exercise_id: 'press', machine_id: machineId, position, seconds, logged_at: time });
      }
    };
    await hold('2026-03-01', 'm', [30, 35]);
    await hold('2026-03-02', 'n', [60]);
    await hold('2026-03-03', 'p', [50]);
    // One that was merged into another counts for it.
    await test.store.mergeMachines('p', 'm');
    expect(Object.fromEntries((await list(gymA)).yours.map((row) => [row.machineId, rowText(row)]))).toEqual({
      m: 'Machine Chest Press, last time 50 s', n: 'Machine Chest Press, last time 60 s', o: 'Machine Chest Press, no sets yet',
    });
  });
});

describe('the order', () => {
  const ids = (rows: GymRow[]) => rows.map(({ machineId }) => machineId!);
  beforeEach(async () => {
    await machine('m', 'Red Press', gymA);
    await machine('n', 'Blue Press', gymA);
    await machine('o', 'Low Press', gymB);
    await machine('p', 'Any Press', null);
  });

  it('stays as it was when rows are ticked, answered and unticked', async () => {
    const before = ids((await list(gymA)).yours);
    expect(before).toEqual(['n', 'm', 'p', 'o']);
    const now = async () => ids(inOrder((await list(gymA)).yours, before, gymA).rows);
    await tick(test.store, { exerciseId: 'press', machineId: 'p' }, gymA);
    await untick(test.store, { exerciseId: 'press', machineId: 'n' }, gymA);
    expect(await now()).toEqual(before);
    // Another machine takes the place of the one it is different from.
    const id = await answerSame(test.store, { machineId: 'o', gymId: gymA, same: false });
    expect(await now()).toEqual(['n', 'm', 'p', id]);
  });

  it('has a new one first, and one that came back at its place', async () => {
    const before = ids((await list(gymA)).yours);
    await machine('q', 'Zed Press', gymA);
    await test.store.remove('machines', 'm');
    const next = inOrder((await list(gymA)).yours, before, gymA);
    expect(ids(next.rows)).toEqual(['q', 'n', 'p', 'o']);
    await test.store.put('machines', { id: 'm' });
    // The new one does not move from then on either.
    await untick(test.store, { exerciseId: 'press', machineId: 'q' }, gymA);
    await machine('r', 'Yet Another', gymA);
    expect(ids(inOrder((await list(gymA)).yours, next.order, gymA).rows)).toEqual(['r', 'q', 'n', 'm', 'p', 'o']);
  });
});

describe('ticking', () => {
  it('ticking an imported machine attaches its history', async () => {
    await machine('fn-m-1', 'Old Press', null);
    await earlier('2026-03-02', 'fn-m-1', [90]);
    expect(await tick(test.store, await find(gymA, 'Old Press'), gymA)).toBe('done');
    expect(lines((await list(gymA)).yours)).toEqual([['Old Press', 'Machine Chest Press', true]]);
    expect(await screen(gymA, null)).toMatchObject({ machineId: 'fn-m-1', suggestion: { weight: 90, reps: 11 } });
  });

  it('a common machine is only marked, and a first set makes its machine', async () => {
    expect(await tick(test.store, await find(gymA, 'Cable Row'), gymA)).toBe('done');
    expect((await find(gymA, 'Cable Row')).on).toBe(true);
    expect((await find(gymB, 'Cable Row')).on).toBe(false);
    expect(await machines()).toEqual([]);
  });

  it('a double tap does the same once', async () => {
    await machine('m', 'Red Press', null);
    const row = await find(gymA, 'Red Press');
    expect(await Promise.all([tick(test.store, row, gymA), tick(test.store, row, gymA)])).toEqual(['done', 'done']);
    const before = await test.db.all('SELECT * FROM machine_gyms');
    await tick(test.store, row, gymA);
    expect(await test.db.all('SELECT * FROM machine_gyms')).toEqual(before);
    const [first, second] = await Promise.all([untick(test.store, row, gymA), untick(test.store, row, gymA)]);
    expect(second).toEqual([]);
    await test.store.undoHide(first);
    expect((await find(gymA, 'Red Press')).on).toBe(true);
  });

  it('a second gym asks once', async () => {
    await machine('m', 'Leg Thing', gymB);
    await earlier('2026-03-02', 'm', [90]);
    const answer = await tick(test.store, await find(gymA, 'Leg Thing'), gymA);
    expect(answer).toEqual({
      ask: { machineId: 'm', name: 'Leg Thing', gym: 'Gym B', last: ['Last time at Gym B', '90 lb, 10 reps'] },
    });
    // Nothing is saved before the answer.
    expect((await find(gymA, 'Leg Thing')).on).toBe(false);
    await answerSame(test.store, { machineId: 'm', gymId: gymA, same: false });
    expect(lines((await list(gymA)).yours)).toEqual([['Leg Thing', 'Machine Chest Press', true]]);
    expect(lines((await list(gymB)).yours)).toEqual([['Leg Thing', 'Machine Chest Press', true]]);
    expect(await tick(test.store, { exerciseId: 'press', machineId: 'm' }, gymA)).toBe('done');
    expect(await machines()).toHaveLength(2);
  });

  it('different starts with a guess from the first', async () => {
    await machine('m', 'Leg Thing', gymB, { unit: 'lb', step: 10, step_unit: 'lb', plates: 1, note: 'Seat 4' });
    await earlier('2026-03-02', 'm', [100]);
    const id = await answerSame(test.store, { machineId: 'm', gymId: gymA, same: false });
    expect(await screen(gymA, id)).toMatchObject({
      title: 'Leg Thing', note: null, setup: { step: 10, plates: true }, suggestion: { weight: 80, reps: 10 },
      reason: 'A guess from another machine',
    });
  });

  it('same shares records', async () => {
    await machine('m', 'Leg Thing', gymB);
    await earlier('2026-03-02', 'm', [100]);
    expect(await answerSame(test.store, { machineId: 'm', gymId: gymA, same: true })).toBe('m');
    const { bests } = await screen(gymA, 'm');
    expect(bests.rows.at(-1)).toMatchObject({ weight: 100, reps: 10 });
    expect((await find(gymA, 'Leg Thing')).on).toBe(true);
    expect((await find(gymB, 'Leg Thing')).on).toBe(true);
  });

  it('unticking keeps the history', async () => {
    await machine('m', 'Red Press', gymA);
    await earlier('2026-03-02', 'm', [90]);
    const hidden = await untick(test.store, await find(gymA, 'Red Press'), gymA);
    // It was not imported.
    expect(lines((await list(gymA)).yours)).toEqual([['Red Press', 'Machine Chest Press', false]]);
    expect((await test.store.availableAt(gymA)).map(({ id }) => id)).not.toContain('press');
    await test.store.undoHide(hidden);
    expect((await find(gymA, 'Red Press')).on).toBe(true);
    await untick(test.store, await find(gymA, 'Red Press'), gymA);
    expect(await tick(test.store, await find(gymA, 'Red Press'), gymA)).toBe('done');
    expect(await screen(gymA, null)).toMatchObject({ machineId: 'm', suggestion: { weight: 90 } });
  });

  it('a machine without a name comes back with its sets too, at its own gym only', async () => {
    await machine('x', null, gymA);
    await earlier('2026-03-02', 'x', [90]);
    expect(lines((await list(gymA)).yours)).toEqual([['Machine Chest Press', 'Chest', true]]);
    await untick(test.store, await find(gymA, 'Machine Chest Press'), gymA);
    expect(await find(gymB, 'Machine Chest Press')).toMatchObject({ machineId: null });
    const row = await find(gymA, 'Machine Chest Press');
    expect(row).toMatchObject({ machineId: 'x', on: false });
    await tick(test.store, row, gymA);
    expect(await screen(gymA, null)).toMatchObject({ machineId: 'x', suggestion: { weight: 90 } });
  });

  it('a free weight can be taken out of a gym and put back', async () => {
    await untick(test.store, await find(gymA, 'Bench', 'bench'), gymA);
    expect((await find(gymA, 'Bench', 'bench')).on).toBe(false);
    expect((await find(gymB, 'Bench', 'bench')).on).toBe(true);
    await tick(test.store, await find(gymA, 'Bench', 'bench'), gymA);
    expect((await find(gymA, 'Bench', 'bench')).on).toBe(true);
  });

  it('one machine of a hidden exercise does not bring the others back', async () => {
    await machine('m', 'Red Press', gymA);
    await machine('n', 'Blue Press', gymA);
    await test.store.hideAt('press', null, gymA);
    expect((await list(gymA)).yours.map(({ on }) => on)).toEqual([false, false]);
    await tick(test.store, await find(gymA, 'Red Press'), gymA);
    expect((await list(gymA)).yours.map(({ title, on }) => [title, on])).toEqual([['Red Press', true], ['Blue Press', false]]);
  });

  it('changes nothing for a deleted machine, exercise or gym', async () => {
    await machine('m', 'Red Press', null);
    const row = await find(gymA, 'Red Press');
    await test.store.remove('machines', 'm');
    await expect(tick(test.store, row, gymA)).rejects.toThrow('deleted');
    await test.store.put('machines', { id: 'm' });
    await test.store.remove('exercises', 'press');
    await expect(tick(test.store, row, gymA)).rejects.toThrow('deleted');
    await test.store.put('exercises', { id: 'press' });
    await deleteGym(test.store, gymA, NOW);
    await expect(tick(test.store, row, gymA)).rejects.toThrow('deleted');
  });
});

describe('"Different, or not sure" once more', () => {
  const different = () => answerSame(test.store, { machineId: 'm', gymId: gymA, same: false });
  beforeEach(async () => {
    await machine('m', 'Leg Thing', gymB);
    await machine('other', 'Other Thing', gymB);
  });

  it('brings back one that was joined with a machine that was deleted since, with its sets', async () => {
    const id = await different();
    await earlier('2026-03-02', id, [90]);
    await test.store.put('machines', { id: 'other', empty_weight: 20, empty_unit: 'lb' });
    await joinMachines(test.store, { machineId: id, otherId: 'other', earlierIncluded: false });
    await test.store.remove('machines', 'other');
    expect(await different()).toBe(id);
    expect(await test.store.get('machines', id)).toMatchObject({ merged_into: null, name: 'Leg Thing', empty_weight: 20 });
    expect(await screen(gymA, id)).toMatchObject({ machineId: id, suggestion: { weight: 110 } });
  });

  it('parts it again from the one it was joined with', async () => {
    const id = await different();
    await joinMachines(test.store, { machineId: id, otherId: 'm' });
    await untick(test.store, { exerciseId: 'press', machineId: 'm' }, gymA);
    expect(await different()).toBe(id);
    expect((await test.store.machinesAt('press', gymA)).map((one) => one.id)).toEqual([id]);
  });

  it('brings back a deleted one as it was', async () => {
    const id = await different();
    await test.store.put('machines', { id, name: 'New Name', note: 'Seat 2' });
    await test.store.remove('machines', id);
    expect(await different()).toBe(id);
    expect(await test.store.get('machines', id)).toMatchObject({ name: 'New Name', note: 'Seat 2' });
  });
});

describe('adding a machine', () => {
  const add = (more: Partial<Parameters<typeof addMachine>[1]> = {}) =>
    addMachine(test.store, { name: 'Red Press', exerciseId: 'press', gymId: gymA, ...more });

  it('puts it at this gym, with an id that is not one made by use', async () => {
    const added = await add({ name: '  Red Press ' });
    expect(added).toEqual({ id: expect.not.stringMatching(/^(um|dm|fn-m-)/) });
    expect(lines((await list(gymA)).yours)).toEqual([['Red Press', 'Machine Chest Press', true]]);
  });

  it('needs a name, and a type that uses machines', async () => {
    await expect(add({ name: ' ' })).rejects.toThrow('name');
    await expect(add({ exerciseId: 'bench' })).rejects.toThrow('machine');
    expect(await machines()).toEqual([]);
  });

  it('a double tap makes one', async () => {
    await Promise.all([add(), add()]);
    expect(await machines()).toHaveLength(1);
  });

  it('asks about one with that name at another gym', async () => {
    await machine('m', 'red press', gymB, { step: 10, step_unit: 'lb', note: 'Seat 4' });
    expect(await add()).toMatchObject({ ask: { machineId: 'm', gym: 'Gym B' } });
    expect(await machines()).toHaveLength(1);
    const answers = await Promise.all([add({ different: ['m'] }), add({ different: ['m'] })]);
    const { id } = answers[0] as { id: string };
    expect(await machines()).toHaveLength(2);
    expect(await test.store.get('machines', id)).toMatchObject({ step: 10, note: null });
    // It is not asked again when the first is opened at this gym.
    expect((await screen(gymA, 'm')).same).toBeNull();
  });

  it('the same one is then at both gyms', async () => {
    await machine('m', 'Red Press', gymB);
    expect(await add({ same: 'm' })).toEqual({ id: 'm' });
    expect((await find(gymA, 'Red Press')).on).toBe(true);
    expect(await machines()).toHaveLength(1);
  });

  it('the same one can come beside one that was said to be different', async () => {
    await machine('m', 'Red Press', gymB);
    await answerSame(test.store, { machineId: 'm', gymId: gymA, same: false });
    expect(await add({ same: 'm' })).toEqual({ id: 'm' });
    expect(await test.store.machinesAt('press', gymA)).toHaveLength(2);
  });

  it('a second and a third one of that name at this gym are other machines', async () => {
    await machine('m', 'Red Press', gymA);
    const asked = await add();
    if (!('ask' in asked)) throw new Error('Not asked');
    expect(sameTitle(asked.ask)).toBe('Is this the Red Press that is here already?');
    expect(await add({ different: ['m'] })).toEqual({ rename: 'Red Press 2' });
    expect(await machines()).toHaveLength(1);
    await Promise.all([1, 2].map(() => add({ name: 'Red Press 2', different: ['m'], renamed: true }).catch(() => null)));
    expect((await list(gymA)).yours.map(({ title }) => title)).toEqual(['Red Press', 'Red Press 2']);
    // The next free number, and never "Red Press 2 2".
    const [, second] = (await list(gymA)).yours;
    expect(await add({ name: 'red press 2', different: [second.machineId!] })).toEqual({ rename: 'red press 3' });
    expect(await add({ different: ['m'] })).toEqual({ rename: 'Red Press 3' });
  });

  it('the new name cannot be that of another one here either', async () => {
    await machine('m', 'Red Press', gymA, { step: 10, step_unit: 'lb' });
    for (const name of ['red press', ' Red Press ']) {
      await expect(add({ name, different: ['m'], renamed: true })).rejects.toThrow(Refused);
    }
    // At another gym it can, and it is asked about.
    await machine('n', 'Blue Press', gymB);
    expect(await add({ name: 'Blue Press', different: ['m'], renamed: true })).toMatchObject({ ask: { machineId: 'n' } });
    const { id } = await add({ name: 'Left Press', different: ['m'], renamed: true }) as { id: string };
    expect(await test.store.get('machines', id)).toMatchObject({ name: 'Left Press', step: 10 });
  });

  it('asks about those at other gyms before it needs a name', async () => {
    await machine('m', 'Red Press', gymA);
    await machine('n', 'Red Press', gymB, { step: 10, step_unit: 'lb' });
    expect(await add({ different: ['m'] })).toMatchObject({ ask: { machineId: 'n' } });
    expect(await add({ different: ['m', 'n'] })).toEqual({ rename: 'Red Press 2' });
    const { id } = await add({ name: 'Red Press 2', different: ['m', 'n'], renamed: true }) as { id: string };
    expect(await test.store.get('machines', id)).toMatchObject({ name: 'Red Press 2', step: 10 });
    // It is not asked about again from the list.
    expect(await list(gymA).then(({ yours }) => yours.map(({ machineId }) => machineId))).toEqual(['m', id]);
  });

  it('a number that belongs to the name stays', async () => {
    await machine('m', 'Series 9000', gymA);
    expect(await add({ name: 'Series 9000', different: ['m'] })).toEqual({ rename: 'Series 9000 2' });
  });

  it('one that comes back gets the name that was typed', async () => {
    await machine('m', 'Red Press', gymB);
    const before = await answerSame(test.store, { machineId: 'm', gymId: gymA, same: false });
    await test.store.put('machines', { id: before, name: 'Old Name' });
    await test.store.remove('machines', before);
    expect(await add({ name: 'RED press', different: ['m'] })).toEqual({ id: before });
    expect(await test.store.get('machines', before)).toMatchObject({ name: 'RED press' });
  });

  it('asks about each one with that name, one after the other', async () => {
    const gymC = await addGym(test.store, 'Gym C', NOW);
    await machine('m', 'Red Press', gymB);
    await machine('n', 'Red Press', gymC);
    expect(await add()).toMatchObject({ ask: { machineId: 'm' } });
    expect(await add({ different: ['m'] })).toMatchObject({ ask: { machineId: 'n' } });
    expect(await add({ different: ['m', 'n'] })).toHaveProperty('id');
  });

  it('asks about one from FitNotes, and one that is in no gym', async () => {
    await machine('fn-m-1', 'Red Press', null);
    const asked = await add();
    if (!('ask' in asked)) throw new Error('Not asked');
    expect(sameTitle(asked.ask)).toBe('Is this your Red Press from FitNotes?');
    expect(sameTitle({ machineId: 'm', name: 'Red Press', gym: '', last: [] })).toBe('Is this the Red Press you had before?');
    expect(sameTitle({ machineId: 'm', name: 'Red Press', gym: 'Gym B', last: [] })).toBe('Same machine as at Gym B?');
  });

  it('one of another type with that name does not count', async () => {
    await test.store.put('machines', { id: 'm', exercise_id: 'hip', name: 'Red Press' });
    expect(await add()).toHaveProperty('id');
  });

  it('offers the closest types, and those that a search finds', async () => {
    const types = await machineTypes(test.store);
    expect(types.map(({ id }) => id)).toEqual(['row', 'press', 'hip']);
    expect(closestTypes(types, 'Seated Chest Press', '')[0].id).toBe('press');
    expect(closestTypes(types, 'Something', '').map(({ id }) => id)).toEqual(['row', 'press', 'hip']);
    expect(closestTypes(types, 'Seated Chest Press', 'cable').map(({ id }) => id)).toEqual(['row']);
    expect(closestTypes(types, '', 'zzz')).toEqual([]);
  });

  it('is never offered an old one', async () => {
    await machine('fn-m-1', 'Old Press', null);
    const added = await add() as { id: string };
    await chooseGym(test.store, gymA, NOW);
    const workoutId = await startWorkout(test.store, NOW, ZONE);
    const log = (machineId: string) => logNext(test.store, {
      workoutId, exerciseId: 'press', machineId, number: 1, unit: 'lb', weight: 50, reps: 5, seconds: null, suggestedReps: null,
    }, NOW);
    expect(await log(added.id)).toMatchObject({ old: [] });
    expect(await log(UNNAMED)).toMatchObject({ old: [] });
  });
});
