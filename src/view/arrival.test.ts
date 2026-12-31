import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME } from '../core/home';
import { exportJson } from '../data/transfer';
import { arrive, createLookout, forgetPlace, hasPlace, hasPlaces, isNewPlace, noteUnknown, saveNoGym, savePlace } from './arrival';
import type { Reading, Unknown } from './arrival';
import { addGym, chooseGym, deleteGym, undoMove } from './gyms';
import { readHome, startWorkout } from './home';
import { readDay, readPast } from './past';
import { readStats } from './stats';
import { addSet, at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { endWorkout, readWorkout } from './workout';

const NOW = at('2026-03-05 18:00');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// Invented places, about 1.1 km from each other. 0.001 degrees of latitude is about 111 m.
const A = { lat: 10, lon: 20 };
const B = { lat: 10.01, lon: 20 };
/** For a good reading. A bad one gives null. */
const NOWHERE = { gymId: null, isNew: false };

let test: TestStore;
let gymA: string;
let gymB: string;

/** Moves the clock, which dates what is saved. */
const goTo = (time: number): number => { test.clock.now = time; return time; };
const reading = (place: { lat: number; lon: number }, more: Partial<Reading> = {}): Reading =>
  ({ ...place, accuracy: 20, at: test.clock.now, ...more });
const comeTo = (place: { lat: number; lon: number }, time: number, more: Partial<Reading> = {}) => {
  goTo(time);
  return arrive(test.store, reading(place, more), time, time);
};
const chosen = async () => (await readHome(test.store, test.clock.now, ZONE)).gymId;
const pick = (gymId: string, time: number) => chooseGym(test.store, gymId, goTo(time));
const visits = async () => (await test.store.list<{ gym_id: string; arrived_at: number }>('visits'))
  .map(({ gym_id: gymId, arrived_at: time }) => [gymId, time]);

beforeEach(async () => {
  test = await openTestStore(NOW - 24 * HOUR);
  const { store } = test;
  gymA = await addGym(store, 'Gym A', test.clock.now);
  gymB = await addGym(store, 'Gym B', test.clock.now);
  await store.put('gyms', { id: gymA, ...A });
  await store.put('gyms', { id: gymB, ...B });
});

describe('a place that no gym is at', () => {
  const start = (time = NOW) => startWorkout(test.store, goTo(time), ZONE);

  // About 1.1 km from B, and further from A.
  const C = { lat: 10.02, lon: 20 };
  const C_AT = (time: number) => ({ at: time, place: C, accuracy: 20 });

  it('is not once a gym was saved there, before or during the workout, until that is forgotten', async () => {
    const gymC = await addGym(test.store, 'C', NOW);
    // The two readings are about 210 m from each other.
    await savePlace(test.store, gymC, { lat: 10.0219, lon: 20, accuracy: 20, at: NOW }, NOW, goTo(NOW));
    const id = await start();
    expect(await isNewPlace(test.store, id, C_AT(NOW - MINUTE))).toBe(false);
    await forgetPlace(test.store, gymC);
    await pick(gymB, NOW);
    expect(await isNewPlace(test.store, id, C_AT(NOW - MINUTE))).toBe(true);
    await savePlace(test.store, gymC, { ...C, accuracy: 20, at: NOW }, NOW, NOW);
    expect(await isNewPlace(test.store, id, C_AT(NOW - MINUTE))).toBe(false);
  });

  it('is asked about in a workout that was started there', async () => {
    const id = await start();
    expect(await isNewPlace(test.store, id, C_AT(NOW - MINUTE))).toBe(true);
    expect(await isNewPlace(test.store, id, null)).toBe(false);
  });

  it('is not when that was long before Start, or only seen after it', async () => {
    const id = await start();
    expect(await isNewPlace(test.store, id, C_AT(NOW - 5 * MINUTE))).toBe(true);
    expect(await isNewPlace(test.store, id, C_AT(NOW - 5 * MINUTE - 1))).toBe(false);
    expect(await isNewPlace(test.store, id, C_AT(NOW + 1))).toBe(false);
  });

  it('is not at Home, nor at a gym whose place is not saved, which can be this one', async () => {
    const id = await start();
    await pick(HOME.id, NOW);
    expect(await isNewPlace(test.store, id, C_AT(NOW))).toBe(false);
    await pick(gymB, NOW);
    expect(await isNewPlace(test.store, id, C_AT(NOW))).toBe(true);
    await forgetPlace(test.store, gymB);
    expect(await isNewPlace(test.store, id, C_AT(NOW))).toBe(false);
  });

  it('is not once the workout is over', async () => {
    const id = await start();
    await addSet(test.store, id, NOW);
    await endWorkout(test.store, id, NOW);
    expect(await isNewPlace(test.store, id, C_AT(NOW))).toBe(false);
  });

  const check = (last: Unknown | null, from: Reading | null, time: number) => noteUnknown(test, last, from, time, goTo(time));

  it('is one that is further from every gym than the reading can be wrong', async () => {
    goTo(NOW);
    expect(await check(null, reading(C), NOW)).toEqual(C_AT(NOW));
    // About 278 m from B.
    const near = { lat: 10.0125, lon: 20 };
    expect(await check(null, { ...near, accuracy: 60, at: NOW }, NOW)).toEqual({ at: NOW, place: near, accuracy: 60 });
    expect(await check(C_AT(NOW), { ...near, accuracy: 90, at: NOW }, NOW)).toBeNull();
    expect(await check(C_AT(NOW), { ...B, accuracy: 20, at: NOW }, NOW)).toBeNull();
  });

  it('is forgotten at a later check without a good reading', async () => {
    expect(await check(C_AT(NOW), null, NOW + MINUTE)).toBeNull();
    expect(await check(C_AT(NOW), { ...C, accuracy: 300, at: NOW + MINUTE }, NOW + MINUTE)).toBeNull();
    expect(await check(C_AT(NOW), { ...C, accuracy: 20, at: NOW - 10 * MINUTE }, NOW + MINUTE)).toBeNull();
  });

  it('stays the one from before Start while a workout goes on, unless that is at a gym', async () => {
    const before = C_AT(NOW - MINUTE);
    await start();
    // Asked for before Start, and only known now.
    expect(await noteUnknown(test, null, { ...C, accuracy: 20, at: NOW }, NOW - 1, NOW)).toEqual(C_AT(NOW - 1));
    for (const later of [{ ...C, accuracy: 20, at: NOW }, null]) expect(await check(before, later, NOW + MINUTE)).toEqual(before);
    expect(await check(before, { ...B, accuracy: 20, at: NOW + MINUTE }, NOW + MINUTE)).toBeNull();
  });

  it('is not asked about again after a no, nor what is within 200 m of it', async () => {
    goTo(NOW);
    await saveNoGym(test.db, C);
    await saveNoGym(test.db, { lat: 50, lon: 20 });
    expect(await check(null, reading(C), NOW)).toBeNull();
    expect(await check(null, reading({ lat: 10.0215, lon: 20 }), NOW)).toBeNull();
    expect(await check(null, reading({ lat: 10.0225, lon: 20 }), NOW)).not.toBeNull();
  });

  it('is kept on this phone only after a no, and can still be saved as a gym', async () => {
    await saveNoGym(test.db, C);
    expect(await exportJson(test.db)).not.toContain('10.02');
    const gymC = await addGym(test.store, 'Gym C', goTo(NOW));
    expect(await savePlace(test.store, gymC, reading(C), NOW, NOW)).not.toBeNull();
    expect(await comeTo(C, NOW + MINUTE)).toMatchObject({ gymId: gymC });
  });
});

describe('arrive', () => {
  it('chooses the gym and saves the visit', async () => {
    expect(await comeTo({ lat: 10.0005, lon: 20 }, NOW)).toEqual({ gymId: gymA, isNew: true });
    expect(await chosen()).toBe(gymA);
    expect(await visits()).toEqual([[gymA, NOW]]);
  });

  it('keeps the last gym away from all of them', async () => {
    expect(await comeTo({ lat: 11, lon: 20 }, NOW)).toEqual(NOWHERE);
    expect(await chosen()).toBe(gymB);
    expect(await visits()).toEqual([]);
  });

  it('a second opening within 3 hours keeps the gym picked by hand', async () => {
    await comeTo(A, NOW);
    await pick(gymB, NOW + MINUTE);
    expect(await comeTo(A, NOW + 3 * HOUR - 1)).toEqual({ gymId: gymA, isNew: false });
    expect(await chosen()).toBe(gymB);
    expect(await visits()).toHaveLength(1);
  });

  it('an arrival 3 hours later replaces the gym picked by hand', async () => {
    await comeTo(A, NOW);
    await pick(gymB, NOW + MINUTE);
    await comeTo(A, NOW + 3 * HOUR);
    expect(await chosen()).toBe(gymA);
    expect(await visits()).toHaveLength(2);
  });

  it('another gym replaces the one picked by hand at once', async () => {
    await comeTo(A, NOW);
    await pick(gymA, NOW + MINUTE);
    await comeTo(B, NOW + HOUR);
    expect(await chosen()).toBe(gymB);
  });

  it.each([MINUTE, 0])('a gym picked while the location was being read stays (%i ms after asking)', async (later) => {
    await pick(gymB, NOW + later);
    goTo(NOW + later + 1000);
    await arrive(test.store, reading(A), NOW, test.clock.now);
    expect(await chosen()).toBe(gymB);
    expect(await visits()).toHaveLength(1);
    await comeTo(A, NOW + later + 5 * MINUTE);
    expect(await chosen()).toBe(gymB);
  });

  it('a workout stays at the gym that was picked by hand for it', async () => {
    await pick(gymB, NOW);
    const id = await startWorkout(test.store, NOW, ZONE);
    await comeTo(A, NOW + MINUTE);
    expect(await test.store.get('workouts', id)).toMatchObject({ gym_id: gymB });
    expect(await chosen()).toBe(gymB);
    await endWorkout(test.store, id, NOW + 2 * MINUTE);
    expect(await chosen()).toBe(gymB);
    expect(await visits()).toEqual([[gymA, NOW + MINUTE]]);
  });

  it('an arrival during a workout chooses the gym once the workout is ended', async () => {
    await pick(gymA, NOW - MINUTE);
    const id = await startWorkout(test.store, goTo(NOW), ZONE);
    await comeTo(B, NOW + HOUR);
    await comeTo(B, NOW + HOUR + 2 * MINUTE);
    expect(await chosen()).toBe(gymA);
    await endWorkout(test.store, id, goTo(NOW + HOUR + 3 * MINUTE));
    expect(await comeTo(B, NOW + HOUR + 4 * MINUTE)).toEqual({ gymId: gymB, isNew: false });
    expect(await chosen()).toBe(gymB);
    expect(await visits()).toEqual([[gymB, NOW + HOUR]]);
  });

  it('an arrival during a workout chooses the gym once the workout has closed by itself', async () => {
    await pick(gymA, NOW - MINUTE);
    const id = await startWorkout(test.store, goTo(NOW), ZONE);
    await addSet(test.store, id, NOW + MINUTE);
    await comeTo(B, NOW + HOUR);
    await comeTo(B, NOW + 2 * HOUR + MINUTE);
    expect(await chosen()).toBe(gymB);
    expect(await test.store.get('workouts', id)).toMatchObject({ gym_id: gymA, ended_at: NOW + MINUTE });
  });

  it.each(['the same gym', 'Home'])('but not when %s was picked by hand after that arrival', async (what) => {
    await pick(gymA, NOW - MINUTE);
    const id = await startWorkout(test.store, goTo(NOW), ZONE);
    await comeTo(B, NOW + HOUR);
    const picked = what === 'Home' ? HOME.id : gymA;
    await pick(picked, NOW + HOUR + MINUTE);
    await endWorkout(test.store, id, goTo(NOW + HOUR + 2 * MINUTE));
    await comeTo(B, NOW + HOUR + 3 * MINUTE);
    expect(await chosen()).toBe(picked);
  });

  it('a workout left open yesterday does not hold it up', async () => {
    const id = await startWorkout(test.store, goTo(NOW - 20 * HOUR), ZONE);
    await addSet(test.store, id, NOW - 20 * HOUR);
    await comeTo(A, NOW);
    expect(await chosen()).toBe(gymA);
    expect(await test.store.get('workouts', id)).toMatchObject({ gym_id: gymB, ended_at: NOW - 20 * HOUR });
  });

  it('a new arrival replaces Home', async () => {
    await pick(HOME.id, NOW - HOUR);
    await comeTo(A, NOW);
    expect(await chosen()).toBe(gymA);
  });

  it('Home picked by hand stays until the next arrival', async () => {
    await comeTo(A, NOW);
    await pick(HOME.id, NOW + MINUTE);
    await comeTo(A, NOW + HOUR);
    expect(await chosen()).toBe(HOME.id);
    await comeTo(A, NOW + 3 * HOUR);
    expect(await chosen()).toBe(gymA);
  });

  it('a workout at Home with a set stays there', async () => {
    await pick(HOME.id, NOW - HOUR);
    const id = await startWorkout(test.store, goTo(NOW), ZONE);
    await addSet(test.store, id, NOW);
    await comeTo(A, NOW + MINUTE);
    expect(await test.store.get('workouts', id)).toMatchObject({ gym_id: HOME.id });
    expect(await chosen()).toBe(HOME.id);
  });

  it('Home is never chosen, even if its row has a place', async () => {
    await pick(HOME.id, NOW - 2 * HOUR);
    await test.store.put('gyms', { id: HOME.id, lat: 30, lon: 30 });
    await pick(gymB, NOW - HOUR);
    expect(await comeTo({ lat: 30, lon: 30 }, NOW)).toEqual(NOWHERE);
    expect(await chosen()).toBe(gymB);
  });

  it.each<[string, Partial<Reading>]>([
    ['inaccurate', { accuracy: 201 }],
    ['of unknown accuracy', { accuracy: null }],
    ['old', { at: NOW - 2 * MINUTE - 1 }],
  ])('a reading that is %s is ignored', async (_, more) => {
    expect(await comeTo(A, NOW, more)).toBeNull();
    expect(await chosen()).toBe(gymB);
    expect(await visits()).toEqual([]);
  });

  it('a deleted gym never matches', async () => {
    await deleteGym(test.store, gymA, test.clock.now);
    expect(await comeTo(A, NOW)).toEqual(NOWHERE);
  });

  it('a visit dated in the future does not hold up others', async () => {
    await test.store.put('visits', { gym_id: gymA, arrived_at: NOW + 48 * HOUR });
    expect(await comeTo(A, NOW)).toEqual({ gymId: gymA, isNew: true });
  });
});

describe('a workout without a set', () => {
  const start = (time = NOW) => startWorkout(test.store, goTo(time), ZONE);
  /** The location that was asked for at Start, a little later. */
  const found = (place: { lat: number; lon: number }, later = 5000, more: Partial<Reading> = {}) => {
    goTo(NOW + later);
    return arrive(test.store, reading(place, more), NOW, test.clock.now);
  };
  const gymOf = async (id: string) => (await readWorkout(test.store, id, test.clock.now, ZONE))?.gymId;

  it.each(['another gym', 'Home', 'no gym'])('goes from %s to the one the location shows', async (from) => {
    if (from === 'Home') await pick(HOME.id, NOW - HOUR);
    const id = await start();
    if (from === 'no gym') await test.store.put('workouts', { id, gym_id: null });
    await found(A);
    expect(await gymOf(id)).toBe(gymA);
    expect(await chosen()).toBe(gymA);
    expect(await test.store.atGymSince(id)).toBe(NOW);
  });

  it('gets the exercises of that gym', async () => {
    await test.store.put('exercises', { id: 'row', name: 'Row', kind: 'machine', everywhere: 0 });
    await test.store.addAt('row', gymA);
    const id = await start();
    const here = async () => (await test.store.availableAt(await test.store.gymOf(id))).map((one) => one.id);
    expect(await here()).not.toContain('row');
    await found(A);
    expect(await here()).toContain('row');
  });

  it('stays where no gym is saved, and without a good location', async () => {
    const id = await start();
    await found({ lat: 11, lon: 20 });
    await found(A, 5000, { accuracy: 201 });
    await found(A, 3 * MINUTE, { at: NOW });
    expect(await gymOf(id)).toBe(gymB);
    expect(await chosen()).toBe(gymB);
  });

  it('goes with a location that comes late, or only when the app is opened again', async () => {
    const id = await start();
    await found(A, 25_000);
    expect(await gymOf(id)).toBe(gymA);
    await comeTo(B, NOW + 20 * MINUTE);
    expect(await gymOf(id)).toBe(gymB);
  });

  it('stays once it has a set, and goes when that was deleted', async () => {
    const id = await start();
    const set = await addSet(test.store, id, NOW + 2000);
    await found(A);
    expect(await gymOf(id)).toBe(gymB);
    expect(await chosen()).toBe(gymB);
    await test.store.remove('sets', set);
    await comeTo(A, NOW + 5 * MINUTE);
    expect(await gymOf(id)).toBe(gymA);
  });

  it.each([['just before Start', -4 * MINUTE], ['while the location was read', 2000]])('stays at a gym picked by hand %s', async (_, when) => {
    let id = '';
    if (when > 0) id = await start();
    await pick(gymB, NOW + when);
    if (when < 0) id = await start();
    await found(A);
    expect(await gymOf(id)).toBe(gymB);
    // Also at a later arrival, as long as it goes on.
    await comeTo(A, NOW + 30 * MINUTE);
    expect(await gymOf(id)).toBe(gymB);
  });

  it('stays at Home picked by hand during it', async () => {
    const id = await start();
    await pick(HOME.id, NOW + 2000);
    await comeTo(A, NOW + 10 * MINUTE);
    expect(await gymOf(id)).toBe(HOME.id);
  });

  it('stays after Undo of a move by hand', async () => {
    const id = await start();
    const moved = await pick(gymA, NOW + 1000);
    goTo(NOW + 2000);
    await undoMove(test.store, moved!, test.clock.now);
    await comeTo(A, NOW + 10 * MINUTE);
    expect(await gymOf(id)).toBe(gymB);
  });

  it('goes by what was chosen last, by hand or by a location', async () => {
    await pick(gymB, NOW - 3 * MINUTE);
    await comeTo(A, NOW - 2 * MINUTE);
    const id = await start();
    await found(B);
    expect(await gymOf(id)).toBe(gymB);
  });

  it('stays at a gym picked by hand in the same moment as a location found it', async () => {
    await comeTo(A, NOW - MINUTE);
    await pick(gymA, NOW - MINUTE);
    const id = await start();
    await found(B);
    expect(await gymOf(id)).toBe(gymA);
  });

  it('says what moved, only when something did', async () => {
    await start();
    expect(await found(A)).toMatchObject({ gymId: gymA, moved: { from: gymB, to: gymA } });
    expect((await comeTo(A, NOW + MINUTE))?.moved).toBeUndefined();
  });

  it('goes back with Undo, and stays there', async () => {
    const id = await start();
    const { moved } = (await found(A))!;
    goTo(NOW + 8000);
    await undoMove(test.store, moved!, test.clock.now);
    expect(await gymOf(id)).toBe(gymB);
    expect(await chosen()).toBe(gymB);
    await comeTo(A, NOW + 10 * MINUTE);
    await comeTo(B, NOW + 20 * MINUTE);
    await comeTo(A, NOW + 30 * MINUTE);
    expect(await gymOf(id)).toBe(gymB);
  });

  it('goes from a gym that a location chose just before Start', async () => {
    await comeTo(A, NOW - MINUTE);
    const id = await start();
    await found(B);
    expect(await gymOf(id)).toBe(gymB);
  });

  it('stays at that gym once it was picked by hand too', async () => {
    await comeTo(A, NOW - 2 * MINUTE);
    await pick(gymA, NOW - MINUTE);
    const id = await start();
    await found(B);
    expect(await gymOf(id)).toBe(gymA);
  });
});

describe('saving where a gym is', () => {
  beforeEach(async () => { await forgetPlace(test.store, gymA); });

  it('saves it, and counts as arriving there', async () => {
    goTo(NOW);
    expect(await hasPlace(test.store, gymA)).toBe(false);
    expect(await savePlace(test.store, gymA, reading(A), NOW, NOW)).not.toBeNull();
    expect(await hasPlace(test.store, gymA)).toBe(true);
    expect(await chosen()).toBe(gymA);
    await pick(gymB, NOW + MINUTE);
    await comeTo(A, NOW + HOUR);
    expect(await chosen()).toBe(gymB);
    expect(await visits()).toEqual([[gymA, NOW]]);
  });

  it.each<[string, Partial<Reading>]>([
    ['less accurate than 100 m', { accuracy: 101 }],
    ['of unknown accuracy', { accuracy: null }],
    ['old', { at: NOW - 2 * MINUTE - 1 }],
  ])('refuses a reading that is %s', async (_, more) => {
    goTo(NOW);
    expect(await savePlace(test.store, gymA, reading(A, more), NOW, NOW)).toBeNull();
    expect(await hasPlace(test.store, gymA)).toBe(false);
    expect(await visits()).toEqual([]);
  });

  it('never brings back a gym that was deleted meanwhile', async () => {
    await deleteGym(test.store, gymA, goTo(NOW));
    await expect(savePlace(test.store, gymA, reading(A), NOW, NOW)).rejects.toThrow('deleted');
    expect(await test.store.get('gyms', gymA)).toBeNull();
  });

  it('counts as chosen by hand, so that a gym close by does not take the workout', async () => {
    await savePlace(test.store, gymA, reading(A, { at: goTo(NOW - MINUTE) }), NOW - MINUTE, NOW - MINUTE);
    const id = await startWorkout(test.store, goTo(NOW), ZONE);
    await comeTo(B, NOW + MINUTE);
    expect(await test.store.gymOf(id)).toBe(gymA);
  });

  it('refuses Home', async () => {
    await pick(HOME.id, NOW);
    await expect(savePlace(test.store, HOME.id, reading(A), NOW, NOW)).rejects.toThrow('Home');
  });

  it('knows whether there is a place to look for at all', async () => {
    expect(await hasPlaces(test.store)).toBe(true);
    await forgetPlace(test.store, gymB);
    expect(await hasPlaces(test.store)).toBe(false);
    expect(await comeTo(B, NOW)).toEqual(NOWHERE);
  });
});

describe('the time of a workout', () => {
  const minutes = async (id: string, time: number) => (await readWorkout(test.store, id, time, ZONE))?.minutes;
  const start = (time: number) => startWorkout(test.store, goTo(time), ZONE);

  it('runs from the arrival', async () => {
    await comeTo(A, NOW);
    const id = await start(NOW + 12 * MINUTE);
    expect(await minutes(id, NOW + 42 * MINUTE)).toBe(42);
    expect(await test.store.get('workouts', id)).toMatchObject({ started_at: NOW + 12 * MINUTE });
  });

  it('runs from Start without an arrival, and with an old one', async () => {
    await comeTo(A, NOW - 3 * HOUR);
    const id = await start(NOW);
    expect(await minutes(id, NOW + 5 * MINUTE)).toBe(5);
  });

  it('runs from Start when the arrival was at another gym or came after it', async () => {
    await comeTo(B, NOW - HOUR);
    await pick(gymA, NOW - HOUR + MINUTE);
    const id = await start(NOW);
    await comeTo(A, NOW + MINUTE);
    expect(await minutes(id, NOW + 5 * MINUTE)).toBe(5);
  });

  it('runs from Start for a second workout after one arrival', async () => {
    await comeTo(A, NOW);
    const first = await start(NOW + MINUTE);
    await addSet(test.store, first, NOW + 30 * MINUTE);
    await endWorkout(test.store, first, goTo(NOW + 40 * MINUTE));
    const id = await start(NOW + 90 * MINUTE);
    expect(await minutes(id, NOW + 95 * MINUTE)).toBe(5);
  });

  it.each(['found', 'saved'])('runs from Start for a second workout when the place was %s during the first', async (how) => {
    await pick(gymA, NOW - MINUTE);
    const first = await start(NOW);
    if (how === 'found') await comeTo(A, NOW + 5000);
    else await savePlace(test.store, gymA, reading(A, { at: goTo(NOW + 5000) }), NOW + 5000, NOW + 5000);
    expect(await visits()).toHaveLength(1);
    expect(await minutes(first, NOW + 30 * MINUTE)).toBe(30);
    await addSet(test.store, first, NOW + 30 * MINUTE);
    await endWorkout(test.store, first, goTo(NOW + 60 * MINUTE));
    const id = await start(NOW + 90 * MINUTE);
    expect(await minutes(id, NOW + 95 * MINUTE)).toBe(5);
  });

  it('runs from the arrival after a workout that ended before it', async () => {
    await pick(gymA, NOW - 2 * HOUR);
    const first = await start(NOW - 2 * HOUR);
    await addSet(test.store, first, NOW - HOUR);
    await endWorkout(test.store, first, goTo(NOW - HOUR));
    await comeTo(A, NOW);
    const id = await start(NOW + 10 * MINUTE);
    expect(await minutes(id, NOW + 15 * MINUTE)).toBe(15);
  });
});

describe('the length of an earlier workout', () => {
  const start = (time: number) => startWorkout(test.store, goTo(time), ZONE);
  const end = async (id: string, time: number) => {
    await addSet(test.store, id, time - MINUTE);
    await endWorkout(test.store, id, goTo(time));
  };
  /** What each screen says of the workouts of today, the first one first. */
  async function lengths() {
    const now = goTo(NOW + 10 * HOUR);
    const [day, all, sessions] = await Promise.all([
      readDay(test.store, { date: '2026-03-05' }, now, ZONE), readPast(test.store, { limit: 9 }, now, ZONE),
      readPast(test.store, { limit: 9, of: { exerciseId: 'bench', machineId: null } }, now, ZONE),
    ]);
    expect(all.rows.map(({ place }) => place)).toEqual(sessions.rows.map(({ place }) => place));
    const minutes = day.workouts.map((workout) => workout.minutes);
    expect(all.rows.reverse().map(({ place }) => /, \d+ min$/.exec(place)?.[0])).toEqual(minutes.map((one) => (one === null ? undefined : `, ${one} min`)));
    return minutes;
  }
  const stats = () => readStats(test.store, { exercise: null }, goTo(NOW + 10 * HOUR), ZONE);

  it('runs from the arrival on every screen, and is the same just before and just after End', async () => {
    await comeTo(A, NOW);
    const id = await start(NOW + 12 * MINUTE);
    const time = NOW + 62 * MINUTE + 30_000;
    const running = (await readWorkout(test.store, id, time, ZONE))!.minutes;
    await end(id, time);
    expect(running).toBe(62);
    expect(await lengths()).toEqual([running]);
    expect(await stats()).toMatchObject({ usualMinutes: 62, gyms: [{ name: 'Gym A', value: 62 }] });
  });

  it('runs from Start without an arrival, and with one that is old, later or at another gym', async () => {
    await comeTo(A, NOW - 3 * HOUR);
    await comeTo(B, NOW - HOUR);
    await pick(gymA, NOW - HOUR + MINUTE);
    const id = await start(NOW);
    await comeTo(A, NOW + MINUTE);
    await end(id, NOW + 40 * MINUTE);
    expect(await lengths()).toEqual([40]);
  });

  it('two workouts after one arrival do not both count it', async () => {
    await comeTo(A, NOW);
    await end(await start(NOW + 10 * MINUTE), NOW + 40 * MINUTE);
    const second = await start(NOW + 60 * MINUTE);
    expect((await readWorkout(test.store, second, NOW + 80 * MINUTE, ZONE))!.minutes).toBe(20);
    await end(second, NOW + 80 * MINUTE);
    expect(await lengths()).toEqual([40, 20]);
    expect(await stats()).toMatchObject({ usualMinutes: 30, gyms: [{ value: 30 }] });
  });

  it('stays the same when the gym is deleted, also during the workout', async () => {
    await comeTo(A, NOW);
    const id = await start(NOW + 10 * MINUTE);
    // As on another phone, which does not know of this workout.
    await test.store.remove('gyms', gymA);
    expect((await readWorkout(test.store, id, NOW + 40 * MINUTE, ZONE))!.minutes).toBe(40);
    await end(id, NOW + 40 * MINUTE);
    expect(await lengths()).toEqual([40]);
  });

  it('is still unknown for an imported one, also at a gym after an arrival', async () => {
    await comeTo(A, NOW);
    await test.store.put('workouts', { id: 'fn-w-2026-03-05', gym_id: gymA, date: '2026-03-05', started_at: NOW + MINUTE, ended_at: NOW + 2 * MINUTE });
    await addSet(test.store, 'fn-w-2026-03-05', NOW);
    expect(await lengths()).toEqual([null]);
    expect(await stats()).toMatchObject({ usualMinutes: null, gyms: [] });
  });

  it('counts an arrival also beside an imported workout, whose noon is made up', async () => {
    await comeTo(A, NOW);
    await test.store.put('workouts', { id: 'fn-w-2026-03-05', gym_id: null, date: '2026-03-05', started_at: NOW - MINUTE, ended_at: NOW + 2 * MINUTE });
    await addSet(test.store, 'fn-w-2026-03-05', NOW);
    const id = await start(NOW + 10 * MINUTE);
    expect((await readWorkout(test.store, id, NOW + 40 * MINUTE, ZONE))!.minutes).toBe(40);
    await end(id, NOW + 40 * MINUTE);
    expect(await lengths()).toEqual([null, 40]);
  });

  it('comes with the workouts in one query, however many there are', async () => {
    await comeTo(A, NOW);
    for (let i = 0; i < 4; i++) await end(await start(NOW + (i * 20 + 5) * MINUTE), NOW + (i * 20 + 15) * MINUTE);
    const all = vi.spyOn(test.db, 'all');
    expect(await test.store.pastWorkouts()).toHaveLength(4);
    expect(all).toHaveBeenCalledTimes(1);
  });
});

describe('createLookout', () => {
  /** `look` with an answer for each call, given by the test. */
  function lookout() {
    let now = 0;
    const answers: ((hasAsked: boolean) => void)[] = [];
    const look = vi.fn(() => new Promise<boolean>((resolve) => { answers.push(resolve); }));
    const check = createLookout(look, () => now);
    const answer = async (hasAsked: boolean) => {
      answers.shift()!(hasAsked);
      await new Promise((resolve) => { setTimeout(resolve); });
    };
    return { look, check, answer, wait: (ms: number) => { now += ms; } };
  }

  it('looks again only after a few minutes, whether it found something or not', async () => {
    const { look, check, answer, wait } = lookout();
    check();
    await answer(true);
    wait(3 * MINUTE - 1);
    check();
    expect(look).toHaveBeenCalledTimes(1);
    wait(1);
    check();
    expect(look).toHaveBeenCalledTimes(2);
  });

  it('looks at once for a workout that starts', async () => {
    const { look, check, answer } = lookout();
    check();
    await answer(true);
    check(true);
    expect(look).toHaveBeenCalledTimes(2);
    // Not beside one that is on its way.
    check(true);
    expect(look).toHaveBeenCalledTimes(2);
  });

  it('does not wait when there was nothing to ask, such as before a gym has a place', async () => {
    const { look, check, answer } = lookout();
    check();
    await answer(false);
    check();
    expect(look).toHaveBeenCalledTimes(2);
  });

  it('a failure waits too', async () => {
    const look = vi.fn(() => Promise.reject(new Error('no')));
    const check = createLookout(look, () => 0);
    check();
    await new Promise((resolve) => { setTimeout(resolve); });
    check();
    expect(look).toHaveBeenCalledTimes(1);
  });
});
