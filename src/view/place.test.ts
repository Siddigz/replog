// Home, a place to train without a gym, on every screen that shows a place.
import { beforeEach, describe, expect, it } from 'vitest';
import { HOME } from '../core/home';
import type { Kind } from '../core/types';
import type { LogSet } from '../data/store';
import { exportCsv, exportJson, importJson } from '../data/transfer';
import { readExercise } from './exercise';
import { addExercise, readExerciseSettings } from './exerciseSettings';
import { find, nothingText, readPlace } from './find';
import type { Query } from './find';
import { inOrder, readGym, tick, untick } from './gymList';
import type { GymRow } from './gymList';
import { addGym, chooseGym, deleteGym, listGyms, renameGym, undoMove, wordsAt } from './gyms';
import { readHome, startWorkout } from './home';
import { logNext } from './logging';
import { sameTitle } from './machines';
import { Refused } from './refused';
import { settings } from './settings';
import { at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { dayText, endWorkout, readWorkout, setFocus } from './workout';

const NOW = at('2026-03-05 18:00');

let test: TestStore;

const first = () => readHome(test.store, NOW, ZONE);
const goHome = () => chooseGym(test.store, HOME.id, NOW);
const has = async (gymId: string) => (await test.store.availableAt(gymId)).map(({ id }) => id).sort();
const workout = async (id: string) => (await readWorkout(test.store, id, NOW, ZONE))!;
const list = async (text = '') => (await readGym(test.store, HOME.id, { text, group: null }))!;
const look = (query: Partial<Query> = {}) =>
  find(test.store, { text: '', muscles: [], gymId: HOME.id, onlyHere: true, ...query }, NOW, ZONE);
const titles = (found: { title: string }[]) => found.map(({ title }) => title);
const of = (exerciseId: string, machineId: string | null = null) => ({ exerciseId, machineId });

const log = (workoutId: string, exerciseId: string, more: Partial<LogSet> = {}) => test.store.logSet({
  workoutId, exerciseId, machineId: null, weight: 20, unit: 'lb', reps: 8, seconds: null, suggestedReps: null, ...more,
});

beforeEach(async () => {
  test = await openTestStore(NOW);
  const exercise = (id: string, name: string, kind: string, primary: string, common: number) => test.store.put('exercises', {
    id, name, kind, common, everywhere: kind === 'cable' ? 0 : 1, primary_muscles: JSON.stringify([primary]),
  });
  await exercise('bench', 'Bench', 'barbell', 'chest', 1);
  await exercise('curl', 'Curl', 'dumbbell', 'biceps', 2);
  await exercise('row', 'Cable Row', 'cable', 'lats', 3);
  await exercise('pushUp', 'Push-up', 'bodyweight', 'chest', 4);
});

describe('choosing Home', () => {
  it('makes it once, as the last place, and it is no gym', async () => {
    expect(await listGyms(test.store)).toEqual([]);
    await goHome();
    await goHome();
    const gym = await addGym(test.store, 'Gym A', NOW);
    expect(await listGyms(test.store)).toEqual([{ id: gym, name: 'Gym A' }, HOME]);
    expect((await first()).gyms).toEqual([{ id: gym, name: 'Gym A' }]);
  });

  it('works without any gym, which still can be added', async () => {
    expect(await first()).toMatchObject({ gyms: [], gymId: null });
    await goHome();
    expect(await first()).toMatchObject({ gyms: [], gymId: HOME.id });
    expect(await readPlace(test.store)).toEqual({ gym: HOME, hasGyms: false });
    const id = await startWorkout(test.store, NOW, ZONE);
    expect(await workout(id)).toMatchObject({ gymId: HOME.id, gymName: 'Home', hasGyms: false });
  });

  it('is never chosen by itself', async () => {
    await goHome();
    const gym = await addGym(test.store, 'Gym A', NOW);
    await deleteGym(test.store, gym, NOW);
    expect((await first()).gymId).toBeNull();
  });

  it('cannot be renamed or deleted', async () => {
    await goHome();
    await expect(renameGym(test.store, HOME.id, 'Garage')).rejects.toThrow(Refused);
    await expect(deleteGym(test.store, HOME.id, NOW)).rejects.toThrow(Refused);
    expect(await listGyms(test.store)).toEqual([HOME]);
  });

  it('leaves a gym that is called Home a gym', async () => {
    await goHome();
    const gym = await addGym(test.store, 'home', NOW);
    expect(gym).not.toBe(HOME.id);
    expect(await has(gym)).toEqual(['bench', 'curl', 'pushUp']);
    await renameGym(test.store, gym, 'Home');
    expect(await first()).toMatchObject({ gyms: [{ id: gym, name: 'Home' }], gymId: gym });
    expect(wordsAt(gym).notHere).toBe('Not at this gym');
    expect(await has(HOME.id)).toEqual([]);
    await deleteGym(test.store, gym, NOW);
    expect(await listGyms(test.store)).toEqual([HOME]);
  });
});

describe('what Home has', () => {
  let gym: string;
  beforeEach(async () => {
    gym = await addGym(test.store, 'Gym A', NOW);
    await goHome();
  });

  it('is nothing by itself, so nothing is suggested', async () => {
    expect(await has(HOME.id)).toEqual([]);
    expect(await has(gym)).toEqual(['bench', 'curl', 'pushUp']);
    const id = await startWorkout(test.store, NOW, ZONE);
    expect(await workout(id)).toMatchObject({ next: [], isHomeEmpty: true });
    await chooseGym(test.store, gym, NOW);
    const there = await workout(id);
    expect(there.isHomeEmpty).toBe(false);
    expect(titles(there.next)).toContain('Bench');
  });

  it('is what was ticked, until it is unticked', async () => {
    expect(await tick(test.store, of('pushUp'), HOME.id)).toBe('done');
    expect(await has(HOME.id)).toEqual(['pushUp']);
    const id = await startWorkout(test.store, NOW, ZONE);
    const { next, isHomeEmpty } = await workout(id);
    expect([titles(next), isHomeEmpty]).toEqual([['Push-up'], false]);
    // With nothing for this focus it is still not empty.
    await setFocus(test.store, id, 'legs', NOW);
    expect(await workout(id)).toMatchObject({ next: [], isHomeEmpty: false });
    await untick(test.store, of('pushUp'), HOME.id);
    expect(await has(HOME.id)).toEqual([]);
    expect(await has(gym)).toContain('pushUp');
  });

  it('is what was logged, until "Not at home"', async () => {
    const id = await startWorkout(test.store, NOW, ZONE);
    await log(id, 'curl');
    expect(await has(HOME.id)).toEqual(['curl']);
    const hidden = await test.store.hideAt('curl', null, HOME.id);
    expect(await has(HOME.id)).toEqual([]);
    expect(await has(gym)).toContain('curl');
    await test.store.undoHide(hidden);
    expect(await has(HOME.id)).toEqual(['curl']);
  });

  it('is an exercise that was made there', async () => {
    const id = await addExercise(test.store, { name: 'Towel Row', kind: 'other', muscles: ['lats'] }, HOME.id);
    expect(await has(HOME.id)).toEqual([id]);
  });

  it('is an exercise that was there already and is added again', async () => {
    const add = (gymId: string) => addExercise(test.store, { name: 'curl', kind: 'dumbbell', muscles: ['biceps'] }, gymId);
    expect(await add(gym)).toBe('curl');
    expect(await has(HOME.id)).toEqual([]);
    expect(await add(HOME.id)).toBe('curl');
    expect(await has(HOME.id)).toEqual(['curl']);
    await test.store.hideAt('curl', null, HOME.id);
    await add(HOME.id);
    expect(await has(HOME.id)).toEqual(['curl']);
  });
});

describe('moving a workout in progress', () => {
  it('says when one moved, for the message', async () => {
    const gym = await addGym(test.store, 'Gym A', NOW);
    expect(await goHome()).toBeNull();
    await startWorkout(test.store, NOW, ZONE);
    expect(await goHome()).toBeNull();
    expect(await chooseGym(test.store, gym, NOW)).not.toBeNull();
    // Left open hours ago, it stays where it was.
    expect(await chooseGym(test.store, HOME.id, NOW + 3 * 3_600_000)).toBeNull();
  });

  describe('can be undone', () => {
    /** Where the workout is, what each place has, and which one is chosen. A machine made by use can be another row. */
    const state = async (gym: string) => {
      const machines = async (at: string | null) => (await test.store.machinesAt('row', at)).map(({ id, ...machine }) => machine);
      return {
        open: (await test.store.openWorkout())?.gym_id, home: await has(HOME.id), gym: await has(gym), chosen: await settings(test.store).get('gymId'),
        machines: { home: await machines(HOME.id), gym: await machines(gym), none: await machines(null) },
        last: (await test.store.lastElsewhere({ exerciseId: 'row', machineId: null }, 'lb'))?.sets,
      };
    };

    it.each(['a gym', 'Home', 'no gym'])('from %s, as if it had never moved', async (from) => {
      let gym = '';
      if (from === 'no gym') {
        const id = await startWorkout(test.store, NOW, ZONE);
        gym = await test.store.put('gyms', { name: 'Gym A' });
        await log(id, 'curl');
        await log(id, 'row');
      } else {
        gym = await addGym(test.store, 'Gym A', NOW);
        if (from === 'Home') await goHome();
        const id = await startWorkout(test.store, NOW, ZONE);
        await log(id, 'curl');
        await log(id, 'row');
      }
      const before = await state(gym);
      const moved = (await chooseGym(test.store, from === 'Home' ? gym : HOME.id, NOW))!;
      expect(await state(gym)).not.toEqual(before);
      await undoMove(test.store, moved, NOW);
      expect(await state(gym)).toEqual(before);
    });

    it('keeps a set logged meanwhile, on its machine', async () => {
      const gym = await addGym(test.store, 'Gym A', NOW);
      const other = await addGym(test.store, 'Gym B', NOW);
      await chooseGym(test.store, gym, NOW);
      const machineId = await test.store.put('machines', { exercise_id: 'row', name: 'Low Row' });
      await test.store.put('machine_gyms', { machine_id: machineId, gym_id: other });
      const id = await startWorkout(test.store, NOW, ZONE);
      await log(id, 'curl');
      const moved = (await chooseGym(test.store, other, NOW))!;
      const set = await log(id, 'row', { machineId });
      await undoMove(test.store, moved, NOW);
      expect((await test.store.openWorkout())?.gym_id).toBe(gym);
      expect(await test.store.get('sets', set)).toMatchObject({ workout_id: id, machine_id: machineId, deleted: 0 });
      const named = async (at: string) => (await test.store.machinesAt('row', at)).map((one) => one.id);
      expect(await named(other)).toEqual([machineId]);
      // Here too, as a machine is at every gym that has a set on it.
      expect(await named(gym)).toEqual([machineId]);
    });

    it('not once it is over, or somewhere else', async () => {
      const gym = await addGym(test.store, 'Gym A', NOW);
      const other = await addGym(test.store, 'Gym B', NOW);
      const id = await startWorkout(test.store, NOW, ZONE);
      await log(id, 'curl');
      const moved = (await chooseGym(test.store, gym, NOW))!;
      await chooseGym(test.store, HOME.id, NOW);
      await undoMove(test.store, moved, NOW);
      expect((await test.store.openWorkout())?.gym_id).toBe(HOME.id);

      const again = (await chooseGym(test.store, other, NOW))!;
      await endWorkout(test.store, id, NOW);
      await undoMove(test.store, again, NOW);
      expect(await test.store.get('workouts', id)).toMatchObject({ gym_id: other });
      expect(await settings(test.store).get('gymId')).toBe(other);
    });
  });

  it.each([['from a gym to Home', false], ['from Home to a gym', true]])('%s takes along what it added', async (_, fromHome) => {
    const gym = await addGym(test.store, 'Gym A', NOW);
    const [from, to] = fromHome ? [HOME.id, gym] : [gym, HOME.id];
    await chooseGym(test.store, from, NOW);
    const id = await startWorkout(test.store, NOW, ZONE);
    await log(id, 'curl');
    await log(id, 'row');
    await chooseGym(test.store, to, NOW);
    expect(await has(HOME.id)).toEqual(fromHome ? [] : ['curl', 'row']);
    expect(await has(gym)).toEqual(['bench', 'curl', 'pushUp', ...(fromHome ? ['row'] : [])]);
    expect(await test.store.machinesAt('row', from)).toEqual([]);
    expect(await test.store.machinesAt('row', to)).toHaveLength(1);
    expect((await workout(id)).done).toHaveLength(2);
    // And back, as if it had never moved.
    await chooseGym(test.store, from, NOW);
    expect(await has(HOME.id)).toEqual(fromHome ? ['curl', 'row'] : []);
    expect(await test.store.machinesAt('row', to)).toEqual([]);
  });

  describe('takes along an exercise made at Home', () => {
    let gym: string;
    const make = (name: string, kind: Kind) => addExercise(test.store, { name, kind, muscles: ['lats'] }, HOME.id);
    const move = (to: string) => chooseGym(test.store, to, NOW);
    beforeEach(async () => {
      gym = await addGym(test.store, 'Gym A', NOW);
      await goHome();
    });

    it.each<Kind>(['other', 'cable'])('without a set, and back (%s)', async (kind) => {
      await startWorkout(test.store, NOW, ZONE);
      const id = await make('Towel Row', kind);
      await move(gym);
      expect(await has(HOME.id)).toEqual([]);
      expect(await has(gym)).toContain(id);
      await move(HOME.id);
      expect(await has(HOME.id)).toEqual([id]);
      expect((await has(gym)).includes(id)).toBe(kind === 'other');
    });

    it('with a set too', async () => {
      const workoutId = await startWorkout(test.store, NOW, ZONE);
      const id = await make('Towel Row', 'other');
      await log(workoutId, id);
      await move(gym);
      expect(await has(HOME.id)).toEqual([]);
      await move(HOME.id);
      expect(await has(HOME.id)).toEqual([id]);
    });

    it('that the gym has already', async () => {
      await tick(test.store, of('row'), gym);
      await startWorkout(test.store, NOW, ZONE);
      expect(await make('Cable Row', 'cable')).toBe('row');
      await move(gym);
      expect(await has(HOME.id)).toEqual([]);
      await move(HOME.id);
      expect(await has(HOME.id)).toEqual(['row']);
      expect(await has(gym)).toContain('row');
    });

    describe.each(['a tick', 'a logged set'])('that has a machine at the gym from %s', (from) => {
      beforeEach(async () => {
        await test.store.put('machines', { id: 'm', exercise_id: 'row', name: 'Seated Row' });
        if (from === 'a tick') await tick(test.store, of('row', 'm'), gym);
        else {
          await test.store.put('workouts', { id: 'old', gym_id: gym, date: '2026-03-01', started_at: NOW - 1000, ended_at: NOW - 500 });
          await log('old', 'row', { machineId: 'm' });
        }
        await startWorkout(test.store, NOW, ZONE);
        await make('Cable Row', 'cable');
      });

      it('any number of times', async () => {
        for (let times = 0; times < 2; times += 1) {
          await move(gym);
          expect(await has(HOME.id)).toEqual([]);
          expect(await has(gym)).toContain('row');
          await move(HOME.id);
          expect(await has(HOME.id)).toEqual(['row']);
          expect(await test.store.machinesAt('row', gym)).toMatchObject([{ id: 'm' }]);
        }
      });

      it('also when it was taken off the list of the gym', async () => {
        await move(gym);
        await test.store.hideAt('row', 'm', gym);
        await move(HOME.id);
        expect(await has(HOME.id)).toEqual(['row']);
        expect(await has(gym)).not.toContain('row');
        await move(gym);
        await move(HOME.id);
        expect(await has(HOME.id)).toEqual(['row']);
        expect(await has(gym)).not.toContain('row');
      });
    });

    it('and logged, when its machine was deleted at the gym', async () => {
      const workoutId = await startWorkout(test.store, NOW, ZONE);
      const id = await make('Towel Row', 'cable');
      await log(workoutId, id);
      await move(gym);
      await test.store.remove('machines', (await test.store.machinesAt(id, gym))[0].id);
      await move(HOME.id);
      expect(await has(HOME.id)).toEqual([id]);
    });

    it('that was hidden at Home and brought back', async () => {
      await startWorkout(test.store, NOW, ZONE);
      const id = await make('Towel Row', 'cable');
      await test.store.undoHide(await test.store.hideAt(id, null, HOME.id));
      for (let times = 0; times < 2; times += 1) {
        await move(gym);
        expect(await has(gym)).toContain(id);
        await move(HOME.id);
        expect(await has(HOME.id)).toEqual([id]);
      }
    });

    it('but leaves one that was ticked at Home, before the workout or during it', async () => {
      await tick(test.store, of('curl'), HOME.id);
      await startWorkout(test.store, NOW, ZONE);
      await tick(test.store, of('row'), HOME.id);
      await make('Curl', 'dumbbell');
      await make('Cable Row', 'cable');
      for (const to of [gym, HOME.id, gym, HOME.id]) {
        await move(to);
        expect(await has(HOME.id)).toEqual(['curl', 'row']);
        expect(await has(gym)).not.toContain('row');
      }
    });

    it('but not one that was hidden, has a machine there, or was made without a workout', async () => {
      const before = await make('Rope Row', 'cable');
      await startWorkout(test.store, NOW, ZONE);
      const hidden = await make('Towel Row', 'cable');
      await test.store.hideAt(hidden, null, HOME.id);
      const type = await make('Band Row', 'cable');
      await test.store.put('machines', { id: 'h', exercise_id: type, name: 'Door Cable' });
      await tick(test.store, of(type, 'h'), HOME.id);
      await move(gym);
      expect(await has(gym)).toEqual(['bench', 'curl', 'pushUp']);
      expect(await has(HOME.id)).toEqual([before, type].sort());
    });
  });
});

describe('the page of Home', () => {
  beforeEach(goHome);

  it('lists every exercise, its own first, and keeps them in place while it is open', async () => {
    const { yours, others } = await list();
    expect(titles(yours)).toEqual(['Push-up', 'Curl', 'Bench', 'Cable Row']);
    expect([others, yours.some(({ on }) => on)]).toEqual([[], false]);
    const { order } = inOrder(yours, [], HOME.id);
    await tick(test.store, of('row'), HOME.id);
    await tick(test.store, of('pushUp'), HOME.id);
    const rows: GymRow[] = (await list()).yours;
    expect(rows.map(({ title, on }) => [title, on]))
      .toEqual([['Push-up', true], ['Cable Row', true], ['Curl', false], ['Bench', false]]);
    expect(titles(inOrder(rows, order, HOME.id).rows)).toEqual(['Push-up', 'Curl', 'Bench', 'Cable Row']);
    expect(titles((await list('push up')).yours)).toEqual(['Push-up']);
  });

  it('has its own machines, not those of the gyms', async () => {
    const gym = await addGym(test.store, 'Gym A', NOW);
    for (const [id, name, gymId] of [['g', 'Blue Tower', gym], ['h', 'Door Cable', HOME.id]]) {
      await test.store.put('machines', { id, exercise_id: 'row', name });
      expect(await tick(test.store, of('row', id), gymId)).toBe('done');
    }
    expect(titles((await list()).yours)).toEqual(['Door Cable', 'Push-up', 'Curl', 'Bench']);
    // One that was taken out can be ticked again.
    await untick(test.store, of('row', 'h'), HOME.id);
    expect((await list('door')).yours).toMatchObject([{ machineId: 'h', on: false }]);
  });

  it('starts with body weight and dumbbells, each by how common they are', async () => {
    for (const [id, name, kind, common] of [
      ['dip', 'Dip', 'bodyweight', 6], ['press', 'Press', 'dumbbell', 5], ['band', 'Band Row', 'other', 0],
    ] as const) await test.store.put('exercises', { id, name, kind, common, primary_muscles: '["chest"]' });
    expect(titles((await list()).yours)).toEqual(['Push-up', 'Dip', 'Curl', 'Press', 'Band Row', 'Bench', 'Cable Row']);
  });

  it('tells a type apart from a machine of another type with its name', async () => {
    await test.store.put('exercises', { id: 'pulldown', name: 'Lat Pulldown', kind: 'cable', common: 5, everywhere: 0, primary_muscles: '["lats"]' });
    await test.store.put('machines', { id: 'h', exercise_id: 'pulldown', name: 'Cable Row' });
    await tick(test.store, of('pulldown', 'h'), HOME.id);
    expect((await list('cable row')).yours).toMatchObject([
      { machineId: 'h', title: 'Cable Row', apart: 'no sets yet' }, { exerciseId: 'row', machineId: null, title: 'Cable Row', apart: 'cable' },
    ]);
  });

  it('tells an own exercise apart from another kind with its name', async () => {
    const own = await addExercise(test.store, { name: 'Cable Row', kind: 'machine', muscles: ['lats'] }, HOME.id);
    expect((await list('cable row')).yours).toMatchObject([
      { exerciseId: own, machineId: null, apart: 'machine' }, { exerciseId: 'row', machineId: null, apart: 'cable' },
    ]);
  });
});

describe('Find at Home', () => {
  beforeEach(goHome);

  it('shows everything while Home is empty', async () => {
    const results = await look();
    expect(results).toMatchObject({ isHomeEmpty: true, little: [], elsewhere: [] });
    expect(titles(results.main)).toEqual(['Bench', 'Curl', 'Cable Row', 'Push-up']);
    expect(titles((await look({ muscles: ['chest'] })).main)).toEqual(['Bench', 'Push-up']);
    expect(titles((await look({ text: 'curl' })).main)).toEqual(['Curl']);
    const query = { text: '', muscles: ['chest', 'lats'] as const };
    const both = await look({ ...query, text: 'zzz' });
    expect(nothingText({ ...query, text: 'zzz' }, HOME.name, both)).toBe('Nothing that works any of them is called “zzz”.');
    expect(nothingText(query, HOME.name, await look(query))).toBe('Nothing works both.');
  });

  it('keeps to what was added from then on', async () => {
    await tick(test.store, of('curl'), HOME.id);
    const results = await look();
    expect([titles(results.main), results.isHomeEmpty]).toEqual([['Curl'], false]);
    const search = await look({ text: 'bench' });
    expect([search.main, titles(search.elsewhere)]).toEqual([[], ['Bench']]);
    expect(titles((await look({ onlyHere: false })).main)).toHaveLength(4);
  });

  it('is not empty when only the switch is off, nor at a gym without exercises', async () => {
    const gym = await addGym(test.store, 'Gym A', NOW);
    for (const id of ['bench', 'curl', 'pushUp']) await test.store.hideAt(id, null, gym);
    expect(await look({ gymId: gym })).toMatchObject({ isHomeEmpty: false, main: [] });
  });
});

describe('the words', () => {
  it('say at home, never "at Home gym"', async () => {
    const gym = await addGym(test.store, 'Gym A', NOW);
    await goHome();
    const id = await startWorkout(test.store, NOW, ZONE);
    expect(dayText(await workout(id))).toBe('Workout at home');
    await setFocus(test.store, id, 'push', NOW);
    expect(dayText(await workout(id))).toBe('Push day at home');
    expect([wordsAt(HOME.id).notHere, wordsAt(gym).notHere]).toEqual(['Not at home', 'Not at this gym']);
    await test.store.put('machines', { id: 'h', exercise_id: 'row', name: 'Door Cable' });
    await tick(test.store, of('row', 'h'), HOME.id);
    const asked = await tick(test.store, of('row', 'h'), gym);
    expect(asked !== 'done' && sameTitle(asked.ask)).toBe('Same machine as at Home?');
  });

  it('call it Home, whatever name its row has', async () => {
    await test.store.put('gyms', { id: HOME.id, name: 'Garage' });
    await goHome();
    const id = await startWorkout(test.store, NOW, ZONE);
    await log(id, 'row');
    expect(await listGyms(test.store)).toEqual([HOME]);
    expect((await list()).name).toBe('Home');
    expect(await workout(id)).toMatchObject({ gymName: 'Home' });
    expect([...(await test.store.machineNames()).values()]).toMatchObject([{ gyms: ['Home'] }]);
    expect(await readExerciseSettings(test.store, { ...of('curl'), gymId: HOME.id })).toMatchObject({ gymName: 'Home' });
    const csv = await exportCsv(test.db);
    expect([csv.includes('Home'), csv.includes('Garage')]).toEqual([true, false]);
  });
});

describe('a workout at Home', () => {
  it('counts for the week and the days, and shares what gyms share', async () => {
    const gym = await addGym(test.store, 'Gym A', NOW);
    await goHome();
    test.clock.now = at('2026-03-03 18:00');
    const id = await test.store.put('workouts', { gym_id: HOME.id, date: '2026-03-03', started_at: test.clock.now });
    await log(id, 'curl', { weight: 30, reps: 9 });
    await log(id, 'row', { weight: 40 });
    await test.store.put('workouts', { id, ended_at: test.clock.now });
    test.clock.now = NOW;
    const { daysSince, week, weeks } = await first();
    expect([daysSince, week.days, weeks.at(-1)!.filter(({ trained }) => trained)]).toMatchObject([2, ['Tue'], [{ date: '2026-03-03' }]]);

    await chooseGym(test.store, gym, NOW);
    const next = await startWorkout(test.store, NOW, ZONE);
    expect((await workout(next)).rest.find(({ group }) => group === 'Back')?.days).toBe(2);
    const read = (exerciseId: string) => readExercise(test.store, { exerciseId, machineId: null, workoutId: next }, NOW, ZONE);
    expect((await read('curl'))!.suggestion).toEqual({ weight: 30, reps: 10 });
    // A cable at a gym is another one: only a guess comes from it.
    expect(await read('row')).toMatchObject({ machineId: null, bests: { rows: [] } });
    await logNext(test.store, {
      workoutId: next, exerciseId: 'curl', machineId: null, number: 1, unit: 'lb', weight: 35, reps: 9, seconds: null, suggestedReps: null,
    }, NOW);
    expect((await read('curl'))!.today[0].record).toBe(true);
  });

  it('is in an export, and comes back with what Home has', async () => {
    await goHome();
    await tick(test.store, of('pushUp'), HOME.id);
    await log(await startWorkout(test.store, NOW, ZONE), 'curl');
    const text = await exportJson(test.db);
    test = await openTestStore(NOW);
    await importJson(test.db, text);
    expect(await has(HOME.id)).toEqual(['curl', 'pushUp']);
    expect(await first()).toMatchObject({ gyms: [], gymId: HOME.id });
    expect(await exportJson(test.db)).toBe(text);
  });
});
