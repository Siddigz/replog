// What an imported machine is called on every screen: the name its exercise has now, until the owner gives it one. Made-up data.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { importFitnotes, matchExercises, nameImported, readImported, removeFitnotes } from '../data/fitnotes';
import type { FitnotesData } from '../data/fitnotes';
import { exportCsv, exportJson, importJson } from '../data/transfer';
import { readExerciseSettings, saveExerciseSettings } from './exerciseSettings';
import { find } from './find';
import { addMachine, readGym, rowText } from './gymList';
import { deletedMachines, joinMachines, joinable, undoJoin } from './joining';
import { answerSame, differentId, oldMachines, readMachines } from './machines';
import { machineNamer } from './names';
import { changeExercise } from './ownExercise';
import { ZONE, at, openTestStore } from './testStore';
import type { TestStore } from './testStore';

const NOW = at('2026-05-01 12:00');
const PRESS = 'Leg_Press';
const DATA: FitnotesData = {
  exercises: ['Red Press', 'Blue Press', 'Leg press'].map((name, i) => ({ id: i + 1, name, measure: 'reps' as const, sets: 1 })),
  sets: [100, 150, 200].map((weightLb, i) => ({ id: i + 1, exerciseId: i + 1, date: '2026-03-02', weightLb, reps: 10, seconds: null })),
  bodyWeights: [],
};
const only = (...ids: number[]): FitnotesData => ({
  ...DATA, exercises: DATA.exercises.filter(({ id }) => ids.includes(id)), sets: DATA.sets.filter(({ exerciseId }) => ids.includes(exerciseId)),
});

let test: TestStore;
const bring = (data = DATA) => importFitnotes(test.db, data, new Map(data.exercises.map(({ id }) => [id, PRESS])), ZONE);
const rename = (name: string) => changeExercise(test.store, PRESS, { name });
const title = async (machineId: string) => {
  const { name } = (await test.store.get<{ name: string }>('exercises', PRESS))!;
  return machineNamer(await test.store.machineNames())(name, machineId);
};
const row = async (id = 'fn-m-1') => (await test.db.all<Record<string, unknown>>('SELECT * FROM machines WHERE id = ?', [id]))[0];
beforeEach(async () => {
  test = await openTestStore(NOW);
  await test.store.seedLibrary();
  await test.store.put('gyms', { id: 'gymA', name: 'Gym A' });
  await test.store.put('gyms', { id: 'gymB', name: 'Gym B' });
});

describe('an imported machine', () => {
  it('has the name of its exercise, also after that is renamed, until it gets its own', async () => {
    await bring(only(1));
    expect(await title('fn-m-1')).toEqual({ title: 'Leg Press', type: null });
    await rename('Big Press');
    expect(await title('fn-m-1')).toEqual({ title: 'Big Press', type: null });
    const of = { exerciseId: PRESS, machineId: 'fn-m-1', gymId: null };
    expect((await readExerciseSettings(test.store, of)).name).toBe('Big Press');
    // Another setting does not name it.
    await saveExerciseSettings(test.store, of, { note: 'Seat 4' });
    await rename('Bigger Press');
    expect((await title('fn-m-1')).title).toBe('Bigger Press');
    await saveExerciseSettings(test.store, of, { name: 'By the door' });
    await rename('Leg Press');
    expect(await title('fn-m-1')).toEqual({ title: 'By the door', type: 'Leg Press' });
  });

  it('is found in no gym, by the name it has now and by the one in the file', async () => {
    await bring(only(1));
    await rename('Big Press');
    for (const text of ['big press', 'red press']) {
      const found = await find(test.store, { text, muscles: [], gymId: 'gymA', onlyHere: false }, NOW, ZONE);
      expect(JSON.stringify(found), text).toContain('"machineId":"fn-m-1"');
      expect(JSON.stringify(await readGym(test.store, 'gymA', { text, group: null })), text).toContain('"machineId":"fn-m-1"');
    }
  });

  it('is not taken for the machine without a name', async () => {
    await bring(only(1));
    expect(await test.store.unnamedAt(PRESS, null)).toBeNull();
    await test.store.put('workouts', { id: 'w', gym_id: null, date: '2026-05-01', started_at: NOW });
    const id = await test.store.logSet({ workoutId: 'w', exerciseId: PRESS, machineId: null, weight: 90, unit: 'lb', reps: 8, seconds: null, suggestedReps: null });
    expect((await test.store.get<{ machine_id: string }>('sets', id))!.machine_id).not.toBe('fn-m-1');
  });

  it('that shares its name shows the one in the file wherever they are told apart', async () => {
    await bring();
    expect(await title('fn-m-1')).toEqual({ title: 'Leg Press', type: 'Red Press in your file' });
    expect(await title('fn-m-2')).toEqual({ title: 'Leg Press', type: 'Blue Press in your file' });
    // The same name says nothing.
    expect(await title('fn-m-3')).toEqual({ title: 'Leg Press', type: null });

    const names = await test.store.machineNames();
    const { all } = await readMachines(test.store, { exerciseId: PRESS, gymId: 'gymA' }, names, 'lb');
    expect(all.slice(0, 3).map(({ detail }) => detail)).toEqual([
      'Imported, Red Press in your file, last time 100 lb, 10 reps', 'Imported, Blue Press in your file, last time 150 lb, 10 reps',
      'Imported, last time 200 lb, 10 reps',
    ]);
    expect((await oldMachines(test.store, PRESS, 'lb', '2026-05-01')).map(({ name, last }) => [name, last[0]])).toEqual([
      ['Leg Press', 'Red Press in your file'], ['Leg Press', 'Blue Press in your file'], ['Leg Press', 'Last time Mar 2'],
    ]);
    expect((await joinable(test.store, 'fn-m-3')).map(({ name, detail }) => [name, detail])).toEqual([
      ['Leg Press', 'Red Press in your file, imported, last time 100 lb, 10 reps'],
      ['Leg Press', 'Blue Press in your file, imported, last time 150 lb, 10 reps'],
    ]);
    await test.store.remove('machines', 'fn-m-2');
    expect(await deletedMachines(test.store)).toEqual([{ id: 'fn-m-2', name: 'Leg Press', detail: 'Leg Press, Blue Press in your file' }]);
  });

  it('is asked about when one with its name is added, and one said to be different follows the exercise too', async () => {
    await bring(only(1));
    expect(await addMachine(test.store, { name: 'leg press', exerciseId: PRESS, gymId: 'gymA' }))
      .toMatchObject({ ask: { machineId: 'fn-m-1', name: 'Leg Press', last: ['Red Press in your file', 'Last time', '100 lb, 10 reps'] } });
    await answerSame(test.store, { machineId: 'fn-m-1', gymId: 'gymA', same: true });
    const other = await answerSame(test.store, { machineId: 'fn-m-1', gymId: 'gymB', same: false });
    expect(other).toBe(differentId('fn-m-1', 'gymB'));
    await rename('Big Press');
    expect(await title('fn-m-1')).toEqual({ title: 'Big Press', type: 'At Gym A, Red Press in your file' });
    // It is not in the file.
    expect(await title(other)).toEqual({ title: 'Big Press', type: 'At Gym B' });
  });

  it('is asked about when one is added by its name in the file, and that name can still be given to another', async () => {
    await bring(only(1));
    const add = (more: object = {}) => addMachine(test.store, { name: ' red press', exerciseId: PRESS, gymId: 'gymA', ...more });
    expect(await add()).toMatchObject({ ask: { machineId: 'fn-m-1', name: 'Leg Press', last: ['Red Press in your file', 'Last time', '100 lb, 10 reps'] } });
    expect(await add({ same: 'fn-m-1' })).toEqual({ id: 'fn-m-1' });
    expect(await add()).toMatchObject({ ask: { machineId: 'fn-m-1', isHere: true } });
    const other = await add({ different: ['fn-m-1'] });
    if (!('id' in other)) throw new Error('It was not added');
    expect(other.id).not.toBe('fn-m-1');
    expect(await title(other.id)).toEqual({ title: 'red press', type: 'Leg Press' });
    expect((await title('fn-m-1')).title).toBe('Leg Press');
    // Now one here has the name.
    expect(await add({ different: ['fn-m-1', other.id] })).toMatchObject({ rename: 'red press 2' });
  });

  it('says its name in the file when only that was searched for', async () => {
    await bring(only(1));
    const rows = async (text: string) => {
      const found = await find(test.store, { text, muscles: [], gymId: null, onlyHere: false }, NOW, ZONE);
      const listed = (await readGym(test.store, 'gymA', { text, group: null }))!.yours;
      return [found.main[0].detail, rowText(listed[0])];
    };
    expect(await rows('red')).toEqual(['Quadriceps, Red Press in your file', 'Quadriceps, Red Press in your file, imported']);
    expect(await rows('leg press')).toEqual(['Quadriceps', 'Quadriceps, imported']);
    await test.db.run("UPDATE exercises SET primary_muscles = '[]', secondary_muscles = '[]' WHERE id = ?", [PRESS]);
    expect(await rows('red')).toEqual(['Red Press in your file', 'Red Press in your file, imported']);
    // With another of its name it is there already, once.
    await bring(only(2));
    expect((await rows('red')).join().match(/Red Press/g)).toHaveLength(2);
  });

  it('keeps the name on screen when another one is joined into it', async () => {
    await bring(only(1));
    await test.store.put('machines', { id: 'door', exercise_id: PRESS, name: 'By the door', note: 'Seat 4' });
    const joined = await joinMachines(test.store, { machineId: 'door', otherId: 'fn-m-1' });
    expect(joined).toMatchObject({ machineId: 'fn-m-1', name: 'Leg Press' });
    expect(await title('door')).toEqual({ title: 'Leg Press', type: null });
    expect(await row()).toMatchObject({ name: null, note: 'Seat 4' });
    await rename('Big Press');
    expect((await title('door')).title).toBe('Big Press');
    if ('asks' in joined) throw new Error('It asked');
    await undoJoin(test.store, joined);
    expect([(await title('door')).title, (await title('fn-m-1')).title]).toEqual(['By the door', 'Big Press']);
  });

  it('is joined, exported and restored under the name it has then', async () => {
    await bring(only(1, 2));
    await rename('Big Press');
    expect(await joinMachines(test.store, { machineId: 'fn-m-1', otherId: 'fn-m-2' })).toMatchObject({ name: 'Big Press' });
    expect(await exportCsv(test.db)).toMatch(/Big Press,Big Press,/);
    const text = await exportJson(test.db);
    test = await openTestStore(NOW);
    await test.store.seedLibrary();
    await importJson(test.db, text);
    expect((await title('fn-m-2')).title).toBe('Big Press');
    await rename('Leg Press');
    expect((await title('fn-m-2')).title).toBe('Leg Press');
  });
});

describe('a machine that version 2 imported', () => {
  const { file, export: old } = JSON.parse(readFileSync(join(import.meta.dirname, '../data/fixtures/import-v2.json'), 'utf8')) as { file: FitnotesData; export: object };
  beforeEach(async () => { await importJson(test.db, JSON.stringify(old)); });
  const choices = new Map([[1, PRESS], [2, 'Pullups'], [3, 'Pushups'], [4, 'new'], [5, 'skip']]);

  it('follows its exercise from then on, once', async () => {
    const before = await row();
    expect(before).toMatchObject({ name: 'Red Press', model: null });
    const sets = await test.db.all('SELECT * FROM sets ORDER BY id');
    await nameImported(test.db);
    expect(await row()).toEqual({ ...before, name: null, model: 'Red Press', updated_at: 1, dirty: 1 });
    expect(await title('fn-m-1')).toEqual({ title: 'Leg Press', type: null });
    // An own exercise has the name the owner gave that.
    expect((await test.store.machineNames()).get('fn-m-4')).toMatchObject({ name: 'My Wiggle', inFile: 'Wiggle' });
    const after = await exportJson(test.db);
    await nameImported(test.db);
    expect(await exportJson(test.db)).toBe(after);
    expect(await test.db.all('SELECT * FROM sets ORDER BY id')).toEqual(sets);

    expect(await importFitnotes(test.db, file, choices, 'UTC')).toMatchObject({ workouts: 0, sets: 0, there: 5, differing: 0 });
    expect(await exportJson(test.db)).toBe(after);
    // The old export changes nothing back.
    await importJson(test.db, JSON.stringify(old));
    expect(await exportJson(test.db)).toBe(after);
    expect(await readImported(test.db)).toMatchObject({ sets: 5, losesChanges: false, isSent: false });
    await removeFitnotes(test.db);
    expect(await row()).toBeUndefined();
  });

  it.each<[string, () => Promise<unknown>]>([
    ['named', () => test.store.put('machines', { id: 'fn-m-1', name: 'Mine' })],
    ['changed', () => test.store.put('machines', { id: 'fn-m-1', empty_weight: 20, empty_unit: 'lb' })],
    ['said to be different from another one', async () => {
      await answerSame(test.store, { machineId: 'fn-m-1', gymId: 'gymA', same: true });
      await answerSame(test.store, { machineId: 'fn-m-1', gymId: 'gymB', same: false });
    }],
  ])('stays as it is when it was %s', async (_, change) => {
    await change();
    const before = await row();
    await nameImported(test.db);
    expect(await row()).toEqual(before);
  });

  it('that kept the name in the file for its note does not give it to the one it is joined into', async () => {
    await test.store.put('machines', { id: 'fn-m-1', note: 'Seat 4' });
    await nameImported(test.db);
    expect((await title('fn-m-1')).title).toBe('Red Press');
    await test.store.put('machines', { id: 'fn-m-9', exercise_id: PRESS, model: 'Blue Press' });
    expect(await joinMachines(test.store, { machineId: 'fn-m-1', otherId: 'fn-m-9' })).toMatchObject({ name: 'Leg Press' });
    expect((await title('fn-m-1')).title).toBe('Leg Press');
    expect(await row('fn-m-9')).toMatchObject({ name: null, note: 'Seat 4' });
  });

  it('leaves alone what no import made', async () => {
    await test.store.put('machines', { id: 'mine', exercise_id: PRESS, name: 'Red Press' });
    await test.store.put('machines', { id: 'without', exercise_id: PRESS });
    const before = [await row('mine'), await row('without')];
    await nameImported(test.db);
    expect([await row('mine'), await row('without')]).toEqual(before);
    expect((await test.store.machineNames()).get('without')!.name).toBeNull();
  });
});

describe('a file with the name that the owner gave an exercise', () => {
  const guess = async (name: string) => {
    const library = await test.store.list<{ id: string; name: string; common: number }>('exercises');
    return matchExercises({ exercises: [{ id: 1, name, measure: 'reps', sets: 1 }], sets: [], bodyWeights: [] }, library)[0];
  };

  it('finds it, also in place of a likely one', async () => {
    expect((await guess('Zorp')).exerciseId).toBeNull();
    await rename('Zorp');
    expect(await guess('Zorp')).toMatchObject({ exerciseId: PRESS, sure: true });
    await rename('Hip Thrust');
    expect(await guess('Hip Thrust')).toMatchObject({ exerciseId: PRESS, sure: true });
  });

  it('but the names of RepLog go first', async () => {
    await rename('Deadlift');
    expect((await guess('Deadlift')).exerciseId).toBe('Barbell_Deadlift');
    expect((await guess('Leg Press')).exerciseId).toBe(PRESS);
  });
});
