import { beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '../core/dates';
import { HOME } from '../core/home';
import { createStore } from '../data/store';
import { chooseGym } from './gyms';
import { startWorkout } from './home';
import { blockedText, offerSleepSettings, problemText, readOnce, readReminderPlan, setTold, stepMinute, timeText, wasTold } from './reminders';
import type { PlannedDay } from './reminders';
import { settings } from './settings';
import { ZONE, addSet, at, openTestStore, pastWorkout } from './testStore';
import type { TestStore } from './testStore';
import { readWorkout } from './workout';

// A Friday.
const NOW = at('2026-03-06 09:00');

let test: TestStore;
const read = (now = NOW, quietUntil: string | null = null, zone = ZONE) => readReminderPlan(test.store, now, zone, quietUntil);
const planned = (days: PlannedDay[]) => days.filter((day) => day.isPlanned);

beforeEach(async () => {
  test = await openTestStore(NOW);
  await test.store.put('exercises', { id: 'bench', primary_muscles: '["chest"]' });
  await test.store.put('exercises', { id: 'row', name: 'Row', kind: 'barbell', primary_muscles: '["lats"]' });
  await settings(test.store).set('weeklyGoal', 1);
});

describe('the plan of reminders', () => {
  it('names the days as the first screen does, and the muscle group due', async () => {
    await pastWorkout(test, '2026-03-04');
    const [first] = planned((await read()).days);
    expect(first).toMatchObject({
      date: '2026-03-06', minute: 1200, title: 'Gym tomorrow?', text: '2 days since your last workout. Chest is due.', isEvening: true,
    });
  });

  it('names the group that rested the longest', async () => {
    const groups = ['quadriceps', 'shoulders', 'biceps', 'triceps', 'chest'];
    for (const [i, muscle] of groups.entries()) {
      await test.store.put('exercises', { id: muscle, name: muscle, kind: 'barbell', primary_muscles: `["${muscle}"]` });
      const time = at(`2026-03-04 18:0${i}`);
      const id = await test.store.put('workouts', { date: '2026-03-04', started_at: time, ended_at: time });
      await test.store.put('sets', { workout_id: id, exercise_id: muscle, position: 0, weight: 50, unit: 'lb', reps: 8, logged_at: time });
    }
    const time = at('2026-02-20 18:00');
    const id = await test.store.put('workouts', { date: '2026-02-20', started_at: time, ended_at: time });
    await test.store.put('sets', { workout_id: id, exercise_id: 'row', position: 0, weight: 50, unit: 'lb', reps: 8, logged_at: time });
    const plan = await read();
    // Six workouts at 6 pm, so it comes on the day itself.
    expect(planned(plan.days)[0].text).toBe('3 days since your last workout. Back is due.');
    expect(plan.once).toEqual({ title: 'Time to head to the gym', text: 'Back is due.' });
  });

  it('asks about tomorrow morning when mornings are usual', async () => {
    for (const day of ['02-23', '02-25', '02-27', '03-02', '03-04']) {
      const time = at(`2026-${day} 07:00`);
      await addSet(test.store, await test.store.put('workouts', { date: `2026-${day}`, started_at: time, ended_at: time }), time);
    }
    expect(planned((await read()).days)[0]).toMatchObject({ date: '2026-03-06', minute: 1200, title: 'Gym tomorrow morning?', isEvening: true });
  });

  it('comes on the day itself, 2 hours before the usual time', async () => {
    for (const day of ['02-23', '02-25', '02-27', '03-02', '03-03']) await pastWorkout(test, `2026-${day}`);
    expect(planned((await read()).days)[0]).toMatchObject({
      date: '2026-03-06', minute: 960, title: 'Gym today?', text: '3 days since your last workout. Chest is due.', isEvening: false,
    });
  });

  it('says how many workouts the weekly goal needs', async () => {
    await settings(test.store).set('weeklyGoal', 2);
    await settings(test.store).set('daysOff', 30);
    await pastWorkout(test, '2026-03-05');
    await settings(test.store).set('fixedMinute', 720);
    expect(planned((await read()).days)[0]).toMatchObject({ date: '2026-03-08', text: '1 more workout to reach this week’s goal. Chest is due.' });
  });

  it('does not let imported workouts set the usual time', async () => {
    for (const day of ['23', '24', '25', '26', '27']) {
      const time = at(`2026-02-${day} 18:00`);
      const id = await test.store.put('workouts', { id: `fn-${day}`, date: `2026-02-${day}`, started_at: time, ended_at: time });
      await addSet(test.store, id, time);
    }
    expect(planned((await read()).days)[0]).toMatchObject({ minute: 1200, title: 'Gym tomorrow?', text: '7 days since your last workout. Chest is due.' });
  });

  it('does not let workouts in another time zone set the usual time, but still knows when they began', async () => {
    // In the evening far to the east, which was early on the day before here.
    for (const day of ['23', '24', '25', '26', '27']) {
      const time = at(`2026-02-${day} 04:00`) - 24 * 3_600_000;
      const id = await test.store.put('workouts', { date: `2026-02-${day}`, started_at: time, ended_at: time });
      await addSet(test.store, id, time);
    }
    const plan = await read();
    expect(planned(plan.days)[0]).toMatchObject({ minute: 1200, title: 'Gym tomorrow?' });
    expect(plan.busyAt).toBe(at('2026-02-26 04:00'));
  });

  it('is silent today after a workout today', async () => {
    await pastWorkout(test, '2026-03-01');
    await settings(test.store).set('fixedMinute', 1200);
    const today = await test.store.put('workouts', { date: '2026-03-06', started_at: NOW });
    await addSet(test.store, today, NOW);
    const plan = await read();
    expect(planned(plan.days)[0].date).toBe('2026-03-09');
    expect(plan.busyAt).toBe(NOW);
  });

  it('is silent today as soon as a workout is started, and counts the days from the last one with sets', async () => {
    await pastWorkout(test, '2026-03-01');
    await settings(test.store).set('fixedMinute', 1200);
    await test.store.put('workouts', { date: '2026-03-06', started_at: NOW });
    const plan = await read();
    expect(planned(plan.days)[0]).toMatchObject({ date: '2026-03-07', text: '6 days since your last workout. Chest is due.' });
    expect(plan.busyAt).toBe(NOW);
  });

  it('knows of the last set, also of a workout that began long before it or is over', async () => {
    const id = await test.store.put('workouts', { date: '2026-03-06', started_at: at('2026-03-06 07:00') });
    await addSet(test.store, id, at('2026-03-06 07:10'));
    await addSet(test.store, id, at('2026-03-06 08:55'));
    expect((await read()).busyAt).toBe(at('2026-03-06 08:55'));
    await test.store.put('workouts', { id, ended_at: NOW });
    expect((await read()).busyAt).toBe(at('2026-03-06 08:55'));
  });

  it('does not take the made-up noon of an imported workout for a start or a set', async () => {
    await pastWorkout(test, '2026-03-04');
    const noon = at('2026-03-06 12:00');
    const id = await test.store.put('workouts', { id: 'fn-w-2026-03-06', date: '2026-03-06', started_at: noon, ended_at: noon });
    await addSet(test.store, id, noon);
    const plan = await read(at('2026-03-06 13:00'));
    expect(plan.busyAt).toBe(at('2026-03-04 18:00'));
    // It is still a workout of that day.
    expect(planned(plan.days)[0].date).toBe('2026-03-08');
  });

  it('leaves out a workout that ended without sets', async () => {
    await pastWorkout(test, '2026-03-01');
    await settings(test.store).set('fixedMinute', 1200);
    await test.store.put('workouts', { date: '2026-03-06', started_at: NOW, ended_at: NOW });
    const plan = await read();
    expect(planned(plan.days)[0].date).toBe('2026-03-06');
    expect(plan.busyAt).toBe(at('2026-03-01 18:00'));
  });

  it('knows that the very first workout was started', async () => {
    await test.store.put('workouts', { date: '2026-03-06', started_at: NOW });
    expect(await read()).toMatchObject({ days: [], busyAt: NOW });
  });

  it('has the day after for Tomorrow, also when none is planned then', async () => {
    await pastWorkout(test, '2026-03-01');
    const { days } = await read();
    const third = planned(days)[2];
    expect(third.date).toBe('2026-03-08');
    expect(days.find(({ date }) => date === '2026-03-09')).toMatchObject({ isPlanned: false, text: '8 days since your last workout. Chest is due.' });
  });

  it('is silent until Monday after Not this week, or the Monday after when it asked about a Monday', async () => {
    await pastWorkout(test, '2026-03-01');
    const { days } = await read();
    const until = (date: string) => days.find((day) => day.date === date)!.quietUntil;
    expect(until('2026-03-07')).toBe('2026-03-09');
    expect(until('2026-03-08')).toBe('2026-03-16');
    expect(planned((await read(NOW, '2026-03-09')).days)[0].date).toBe('2026-03-09');
  });

  it('is empty without workouts or when switched off, and still has a text for 1 hour', async () => {
    expect(await read()).toEqual({ days: [], once: { title: 'Time to head to the gym', text: '' }, busyAt: null });
    await pastWorkout(test, '2026-03-01');
    await settings(test.store).set('remind', false);
    expect(await read()).toMatchObject({ days: [], once: { text: 'Chest is due.' } });
  });

  it('goes by the clock where the owner is', async () => {
    await pastWorkout(test, '2026-03-01');
    // 23:30 on the 6th in New York, 20:30 in Los Angeles, where 8 pm has passed as well.
    const late = at('2026-03-06 23:30');
    expect(planned((await read(late, null, 'America/Los_Angeles')).days)[0]).toMatchObject({ date: '2026-03-07', minute: 1200 });
    expect(planned((await read(at('2026-03-06 21:00'), null, 'America/Los_Angeles')).days)[0]).toMatchObject({ date: '2026-03-06', minute: 1200 });
  });
});

describe('what a reminder says to train', () => {
  const muscles = ['quadriceps', 'shoulders', 'biceps', 'chest', 'lats', 'abdominals'];

  /** What Do next shows first when a workout is started at noon on that day, such as "Back". */
  const doNext = async (date: string): Promise<string> => {
    const now = at(`${date} 12:00`);
    const id = await startWorkout(test.store, now, ZONE);
    const { next } = (await readWorkout(test.store, id, now, ZONE))!;
    await test.store.remove('workouts', id);
    return next[0].reason.split(',')[0];
  };

  beforeEach(async () => {
    for (const [i, muscle] of muscles.entries()) {
      await test.store.put('exercises', { id: muscle, name: muscle, kind: 'barbell', everywhere: 1, primary_muscles: `["${muscle}"]` });
      for (const day of [10 + i, 17 + i, 24 - i]) {
        const time = at(`2026-02-${day} 18:00`);
        const id = await test.store.put('workouts', { date: `2026-02-${day}`, started_at: time, ended_at: time });
        await test.store.put('sets', { workout_id: id, exercise_id: muscle, position: 0, weight: 50, unit: 'lb', reps: 8, logged_at: time });
      }
    }
  });

  it('is what Do next offers first on the day it is about', async () => {
    // Chest is trained the most, so it comes first once it has rested.
    for (const day of ['02-25', '02-27', '03-01', '03-03', '03-05']) await pastWorkout(test, `2026-${day}`);
    const { days, once } = await read();
    expect(once.text).toMatch(new RegExp(`^${await doNext('2026-03-06')} (is|are) due\\.$`));
    const seen = new Set<string>();
    for (const day of days.slice(0, 20)) {
      const first = await doNext(day.isEvening ? addDays(day.date, 1) : day.date);
      expect(day.text).toMatch(new RegExp(` ${first} (is|are) due\\.$`));
      seen.add(first);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('pauses before each day that is worked out', async () => {
    let pauses = 0;
    const plan = await readReminderPlan(test.store, NOW, ZONE, null, async () => { pauses++; });
    expect(plan).toEqual(await read());
    // The last workout was on Feb 24, and 14 days after it the answer stays.
    expect(pauses).toBe(5);
  });

  it('names nothing when that fails, and still reminds', async () => {
    const whole = await read();
    const plan = await readReminderPlan({ ...test.store, candidates: () => Promise.reject(new Error('broken')) }, NOW, ZONE, null);
    expect(plan.once.text).toBe('');
    expect(plan.days.map(({ date, isPlanned }) => [date, isPlanned])).toEqual(whole.days.map(({ date, isPlanned }) => [date, isPlanned]));
    expect(plan.days[0].text).toMatch(/^\d+ days since your last workout\.$/);
    // One exercise that cannot be judged.
    const odd = { ...test.store, candidates: async () => [...await test.store.candidates(), { id: 'odd' } as never] };
    expect((await readReminderPlan(odd, NOW, ZONE, null)).days[0].text).toBe(plan.days[0].text);
  });

  it('gives the text for 1 hour alone, the same as the plan', async () => {
    expect(await readOnce(test.store, NOW, ZONE)).toEqual((await read()).once);
  });

  it('leaves out what an import put on the list of Home, as Do next does at a gym', async () => {
    const gym = await test.store.put('gyms', { name: 'Gym' });
    await chooseGym(test.store, gym, NOW);
    const [first] = (await read()).once.text.split(' ');
    const exerciseId = first === 'Back' ? 'lats' : first === 'Legs' ? 'quadriceps' : first.toLowerCase();
    // As the import writes it.
    await createStore(test.db, { now: () => 0, newId: () => 'none' }).put('exercise_gyms', { exercise_id: exerciseId, gym_id: HOME.id, available: 1 });
    const { days, once } = await read();
    expect(once.text).not.toContain(first);
    expect(once.text).toMatch(new RegExp(`^${await doNext('2026-03-06')} `));
    for (const day of days.slice(0, 5)) expect(day.text).toContain(` ${await doNext(day.isEvening ? addDays(day.date, 1) : day.date)} `);
  });

  it('goes by the gym that is chosen, and names nothing where nothing can be suggested', async () => {
    const gym = await test.store.put('gyms', { name: 'Gym' });
    await chooseGym(test.store, gym, NOW);
    for (const muscle of muscles.slice(1)) await test.store.hideAt(muscle, null, gym);
    expect((await read()).once.text).toBe(`${await doNext('2026-03-06')} are due.`);
    await chooseGym(test.store, 'home', NOW);
    for (const muscle of muscles) await test.store.hideAt(muscle, null, 'home');
    const { days, once } = await read();
    expect([once.text, days[0].text]).toEqual(['', expect.stringMatching(/^\d+ days since your last workout\.$/)]);
  });
});

describe('the time of reminders', () => {
  it('reads as on a phone', () => {
    expect([480, 720, 750, 1200, 1185].map(timeText)).toEqual(['8 am', '12 pm', '12:30 pm', '8 pm', '7:45 pm']);
  });

  it('stays between 8 am and 10 pm', () => {
    expect([stepMinute(1200, 1), stepMinute(1320, 1), stepMinute(480, -1), stepMinute(1205, -1)]).toEqual([1215, 1320, 480, 1190]);
  });
});

describe('letting reminders through', () => {
  it('names the one thing to turn on first', () => {
    expect(blockedText(false, false)).toBe('Turn on notifications');
    expect(blockedText(true, false)).toBe('Turn on reminders');
    expect(blockedText(true, true)).toBeNull();
  });

  const offer = () => offerSleepSettings(test.db, test.store);

  it('is offered after the first workout that is over', async () => {
    expect(await offer()).toBe(false);
    const id = await test.store.put('workouts', { date: '2026-03-06', started_at: NOW });
    await addSet(test.store, id, NOW);
    expect(await offer()).toBe(false);
    await test.store.put('workouts', { id, ended_at: NOW });
    expect(await offer()).toBe(true);
  });

  it('is not offered for imported workouts, without reminders, or once it was put away', async () => {
    const id = await test.store.put('workouts', { id: 'fn-1', date: '2026-03-01', started_at: NOW, ended_at: NOW });
    await addSet(test.store, id, NOW);
    expect(await offer()).toBe(false);
    await pastWorkout(test, '2026-03-02');
    await settings(test.store).set('remind', false);
    expect(await offer()).toBe(false);
    await settings(test.store).set('remind', true);
    expect(await wasTold(test.db, 'sleep')).toBe(false);
    await setTold(test.db, 'sleep');
    expect(await offer()).toBe(false);
    expect(await wasTold(test.db, 'notifications')).toBe(false);
  });
});

describe('what the phone held back', () => {
  it('is told for two weeks, only the last of it', () => {
    const missed = { what: 'reminder', at: at('2026-03-04 20:00'), lateMs: 0 } as const;
    const late = { what: 'beep', at: at('2026-03-05 18:00'), lateMs: 12_400 } as const;
    expect(problemText([missed, late], NOW, ZONE)).toBe('A reminder on Mar 4 did not come.');
    expect(problemText([late, missed], NOW, ZONE)).toBe('The beep came 12 s late on Mar 5.');
    expect(problemText([missed], at('2026-03-20 09:00'), ZONE)).toBeNull();
    expect(problemText([], NOW, ZONE)).toBeNull();
  });
});
