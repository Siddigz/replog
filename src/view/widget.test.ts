import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, daysBetween, mondayOf, toLocal } from '../core/dates';
import { HOME } from '../core/home';
import { nameImported, removeFitnotes } from '../data/fitnotes';
import type { FitnotesData } from '../data/fitnotes';
import { createStore } from '../data/store';
import { addGym, chooseGym } from './gyms';
import { DAY_NAMES, readHome, startWorkout } from './home';
import { createChanges, tellWrites } from './live';
import type { Changes } from './live';
import { importReviewed, nothingYet, readLibrary } from './review';
import { settings } from './settings';
import { addSet, at, openTestStore, pastWorkout, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { keepSending, readWidget } from './widget';
import type { WidgetSnapshot } from './widget';
import { endWorkout } from './workout';

// 2026-03-05 is a Thursday.
const NOW = at('2026-03-05 18:00');

let test: TestStore;
beforeEach(async () => { test = await openTestStore(NOW); });

const read = (now = NOW, zone = ZONE): Promise<WidgetSnapshot> => readWidget(test.store, now, zone);
const train = async (...dates: string[]): Promise<void> => {
  for (const date of dates) await pastWorkout(test, date);
};

/** What the Kotlin side makes of a snapshot, by the same rules as its State.kt. */
function shown({ days, goal }: WidgetSnapshot, now: number, zone: string) {
  const today = toLocal(now, zone).date;
  const trained = days.map((day) => (day > today ? today : day));
  const last = trained.at(-1);
  return {
    daysSince: last === undefined ? null : daysBetween(last, today),
    week: { days: DAY_NAMES.filter((_, i) => trained.includes(addDays(mondayOf(today), i))), goal },
  };
}

/** The widget has to show the same as the first screen, also when the snapshot was made days before. */
async function expectAsHome(madeAt = NOW, seenAt = madeAt, zone = ZONE): Promise<void> {
  const { daysSince, week } = await readHome(test.store, seenAt, zone);
  expect(shown(await read(madeAt), seenAt, zone)).toEqual({ daysSince, week });
}

describe('the days', () => {
  it('are none without a workout', async () => {
    expect(await read()).toEqual({ days: [], goal: 3, open: null });
    await expectAsHome();
  });

  it('go back to the Monday of last week, each once', async () => {
    await train('2026-02-22', '2026-02-23', '2026-02-25', '2026-03-02', '2026-03-02', '2026-03-04');
    expect((await read()).days).toEqual(['2026-02-23', '2026-02-25', '2026-03-02', '2026-03-04']);
    await expectAsHome();
  });

  it('always have the last one', async () => {
    await train('2025-11-03', '2025-11-05');
    expect((await read()).days).toEqual(['2025-11-05']);
    await expectAsHome();
  });

  it('are as on the first screen from Sunday to Monday, and weeks after the app was open', async () => {
    await train('2026-03-02', '2026-03-05', '2026-03-08');
    const sunday = at('2026-03-08 22:00');
    await expectAsHome(sunday);
    // The clock went forward on this Sunday.
    await expectAsHome(sunday, Date.parse('2026-03-09T00:00:00-04:00'));
    await expectAsHome(sunday, Date.parse('2026-04-20T12:00:00-04:00'));
  });

  it('are as on the first screen after travelling west, also over the start of the week', async () => {
    await train('2026-02-23', '2026-02-27', '2026-03-02');
    const monday = at('2026-03-02 01:00');
    await expectAsHome(monday, monday, 'America/Los_Angeles');
    expect(shown(await read(monday), monday, 'America/Los_Angeles')).toEqual({ daysSince: 0, week: { days: ['Mon', 'Fri', 'Sun'], goal: 3 } });
  });

  it('count one that is dated after today', async () => {
    await train('2026-03-06');
    await expectAsHome();
  });

  it('leave out one without a set, and one that was deleted', async () => {
    await train('2026-03-02');
    const id = await startWorkout(test.store, NOW, ZONE);
    expect((await read()).days).toEqual(['2026-03-02']);
    await addSet(test.store, id, NOW);
    expect((await read()).days).toEqual(['2026-03-02', '2026-03-05']);
    await test.store.remove('workouts', id);
    expect(await read()).toEqual({ days: ['2026-03-02'], goal: 3, open: null });
    await expectAsHome();
  });

  it('count imported ones', async () => {
    const id = 'fn-2026-03-03';
    await test.store.put('workouts', { id, date: '2026-03-03', started_at: at('2026-03-03 12:00'), ended_at: at('2026-03-03 12:00') });
    await addSet(test.store, id, at('2026-03-03 12:00'));
    expect((await read()).days).toEqual(['2026-03-03']);
    await expectAsHome();
  });

  it('come with the goal', async () => {
    await settings(test.store).set('weeklyGoal', 5);
    expect((await read()).goal).toBe(5);
  });
});

describe('the workout in progress', () => {
  const TWO_HOURS = 2 * 3_600_000;

  it('says since when and until when it can go on without another set', async () => {
    const id = await startWorkout(test.store, NOW, ZONE);
    expect((await read()).open).toEqual({ since: NOW, until: NOW + TWO_HOURS, place: null });
    await addSet(test.store, id, NOW + 600_000);
    expect((await read(NOW + 700_000)).open).toEqual({ since: NOW, until: NOW + 600_000 + TWO_HOURS, place: null });
    await endWorkout(test.store, id, NOW + 700_000);
    expect((await read(NOW + 800_000)).open).toBeNull();
  });

  it('says where it is, and counts from the arrival there', async () => {
    const gym = await addGym(test.store, 'Gym A', NOW);
    await test.store.put('visits', { gym_id: gym, arrived_at: NOW - 300_000 });
    await startWorkout(test.store, NOW, ZONE);
    expect((await read()).open).toMatchObject({ since: NOW - 300_000, place: 'gym' });
    await chooseGym(test.store, HOME.id, NOW);
    expect((await read()).open).toMatchObject({ place: 'home' });
  });
});

describe('keepSending', () => {
  let changes: Changes;
  let send: ReturnType<typeof vi.fn<() => Promise<void>>>;
  beforeEach(() => {
    vi.useFakeTimers();
    changes = createChanges();
    send = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('sends soon after opening, and once after a burst of changes', () => {
    keepSending(changes, send, true);
    vi.advanceTimersByTime(300);
    expect(send).toHaveBeenCalledTimes(1);
    changes.notify();
    vi.advanceTimersByTime(200);
    changes.notify();
    vi.advanceTimersByTime(299);
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('sends at once when the app is left, and what changes after that', () => {
    const sending = keepSending(changes, send, true);
    sending.show(false);
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(send).toHaveBeenCalledTimes(1);
    // Timers stand still in the background.
    changes.notify();
    expect(send).toHaveBeenCalledTimes(2);
    sending.show(true);
    vi.advanceTimersByTime(5000);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('tries again when the app is opened after it failed', async () => {
    const sending = keepSending(changes, send, true);
    send.mockRejectedValueOnce(new Error('no'));
    sending.show(false);
    await vi.advanceTimersByTimeAsync(0);
    sending.show(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('sends at once in the background when asked again', () => {
    const sending = keepSending(changes, send, false);
    expect(send).toHaveBeenCalledTimes(1);
    sending.again();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('without a widget sends only once each time the app is left, for one that comes later', () => {
    let isPlaced = false;
    const sending = keepSending(changes, send, true, () => isPlaced);
    vi.advanceTimersByTime(5000);
    changes.notify();
    vi.advanceTimersByTime(5000);
    expect(send).toHaveBeenCalledTimes(0);
    sending.show(false);
    expect(send).toHaveBeenCalledTimes(1);
    changes.notify();
    changes.notify();
    expect(send).toHaveBeenCalledTimes(1);
    sending.show(true);
    vi.advanceTimersByTime(5000);
    sending.show(false);
    expect(send).toHaveBeenCalledTimes(2);
    isPlaced = true;
    sending.again();
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('ends', () => {
    const sending = keepSending(changes, send, true);
    sending.stop();
    changes.notify();
    vi.advanceTimersByTime(5000);
    expect(send).toHaveBeenCalledTimes(0);
  });
});

it('is sent once for an import, and once when that is removed', async () => {
  const changes = createChanges();
  const told = tellWrites(test.db, changes.notify);
  const store = createStore(told, { now: () => NOW, newId: () => 'x' });
  await store.seedLibrary();
  const sent: WidgetSnapshot[] = [];
  // In the background, where nothing puts several changes together.
  const sending = keepSending(changes, async () => { sent.push(await readWidget(store, NOW, ZONE)); }, false);
  await expect.poll(() => sent.length).toBe(1);
  sent.length = 0;
  const data: FitnotesData = {
    exercises: [{ id: 1, name: 'Leg Press', measure: 'reps', sets: 2 }],
    sets: ['2026-03-02', '2026-03-04'].map((date, i) => ({ id: i + 1, exerciseId: 1, date, weightLb: 100, reps: 8, seconds: null })),
    bodyWeights: [{ id: 1, date: '2026-03-02', time: '07:15:00', value: 150, unit: 'lb' }],
  };
  await importReviewed(told, data, await readLibrary(store), { ...nothingYet, othersRight: true }, ZONE);
  await expect.poll(() => sent.map(({ days }) => days)).toEqual([['2026-03-02', '2026-03-04']]);
  // The names of machines from version 2 change nothing here.
  await nameImported(told);
  await removeFitnotes(told);
  await expect.poll(() => sent.map(({ days }) => days)).toEqual([['2026-03-02', '2026-03-04'], []]);
  sending.stop();
});
