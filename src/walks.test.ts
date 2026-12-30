// Walks through whole weeks at the gym: the real store and the core rules, joined as the screens will join them.
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays } from './core/dates';
import { AREAS } from './core/next';
import type { Area, Focus } from './core/next';
import { platesPerSide, DEFAULT_PLATES } from './core/plates';
import { isHoldRecord, isRecord } from './core/records';
import { planReminders, usualTime } from './core/reminders';
import { setupFor } from './core/setup';
import type { ExerciseSetup } from './core/setup';
import { nextAfterGuess, nextPlanned, suggestHold, suggestSets } from './core/suggest';
import type { LocalDate, Unit } from './core/types';
import type { Db } from './data/db';
import { importFitnotes } from './data/fitnotes';
import type { FitnotesData } from './data/fitnotes';
import { openNodeDb } from './data/nodeDb';
import { migrate } from './data/schema';
import { createStore } from './data/store';
import type { Store } from './data/store';
import { exportJson, importJson } from './data/transfer';
import { readWorkout } from './view/workout';
import type { NextExercise } from './view/workout';

const BENCH = 'Barbell_Bench_Press_-_Medium_Grip';
const PRESS = 'Leg_Press';
const HANG = 'Dead_Hang';

interface Phone { db: Db; store: Store; clock: number }

async function newPhone(name: string): Promise<Phone> {
  const db = openNodeDb();
  await migrate(db);
  let ids = 0;
  const phone = { db, clock: 1_000_000 } as Phone;
  phone.store = createStore(db, { now: () => phone.clock++, newId: () => `${name}-${++ids}` });
  return phone;
}

let phone: Phone;

beforeEach(async () => {
  phone = await newPhone('one');
  await phone.store.seedLibrary();
  await phone.store.put('gyms', { id: 'gymA', name: 'Gym A' });
  await phone.store.put('gyms', { id: 'gymB', name: 'Gym B' });
});

const start = (date: LocalDate, gymId: string | null = 'gymA', on = phone): Promise<string> =>
  on.store.put('workouts', { gym_id: gymId, date, started_at: on.clock });

interface What { exerciseId?: string; machineId?: string | null; unit?: Unit }

/** What the exercise screen suggests during a workout. */
async function plan(workoutId: string, today: LocalDate, what: What = {}, on = phone) {
  const { exerciseId = BENCH, machineId = null, unit: defaultUnit = 'lb' } = what;
  const exercise = (await on.store.get<ExerciseSetup & { rep_min: number; rep_max: number }>('exercises', exerciseId))!;
  const { gym_id: gymId } = (await on.store.get<{ gym_id: string | null }>('workouts', workoutId))!;
  const machine = (await on.store.machinesAt(exerciseId, gymId)).find((m) => m.id === machineId) ?? null;
  const { unit, step, emptyWeight } = setupFor(exercise, machine, defaultUnit);
  return suggestSets({
    history: await on.store.history({ exerciseId, machineId, exceptWorkoutId: workoutId }, unit),
    exerciseDates: await on.store.exerciseDates(exerciseId, workoutId),
    muscleDates: await on.store.muscleDates(exerciseId, workoutId),
    elsewhere: await on.store.lastElsewhere({ exerciseId, machineId, exceptWorkoutId: workoutId }, unit),
    today, repMin: exercise.rep_min, repMax: exercise.rep_max, step, minWeight: emptyWeight,
  });
}

/** What "Do next" shows. */
const next = async (workoutId: string, date: LocalDate): Promise<NextExercise[]> =>
  (await readWorkout(phone.store, workoutId, Date.parse(`${date}T18:00Z`), 'UTC'))!.next;

type Done = [weight: number, reps: number, suggestedReps?: number | null];

async function log(workoutId: string, sets: Done[], what: What = {}, on = phone): Promise<string> {
  let id = '';
  for (const [weight, reps, suggestedReps = null] of sets) {
    id = await on.store.logSet({
      workoutId, exerciseId: what.exerciseId ?? BENCH, machineId: what.machineId ?? null, weight,
      unit: what.unit ?? 'lb', reps, seconds: null, suggestedReps,
    });
  }
  return id;
}

const machineOf = async (setId: string, on = phone): Promise<string> =>
  (await on.store.get<{ machine_id: string }>('sets', setId))!.machine_id;

/** Does the workout exactly as suggested. */
async function follow(date: LocalDate, what: What = {}): Promise<Done[]> {
  const workoutId = await start(date);
  const { sets } = await plan(workoutId, date, what);
  const done = sets.map(({ weight, reps }): Done => [weight, reps, reps]);
  await log(workoutId, done, what);
  return done;
}

describe('the first workout', () => {
  it('starts from nothing and leaves something to go by', async () => {
    const today = '2026-03-02';
    const w = await start(today);
    const picks = await next(w, today);
    expect(picks.map((pick) => pick.reason)).toEqual(['Chest, not done yet', 'Back, not done yet', 'Legs, not done yet']);
    expect(picks[0].exerciseId).toBe(BENCH);
    expect(await plan(w, today)).toMatchObject({ mode: 'none', sets: [] });

    await log(w, [[45, 12], [95, 10]]);
    expect((await next(w, today)).map((pick) => pick.exerciseId)).not.toContain(BENCH);

    // The machine is not known yet, and is offered once it has been used.
    expect(await phone.store.machinesAt(PRESS, 'gymA')).toEqual([]);
    const machineId = await machineOf(await log(w, [[180, 10]], { exerciseId: PRESS }));
    expect(await phone.store.machinesAt(PRESS, 'gymA')).toMatchObject([{ id: machineId, name: null }]);
    expect((await phone.store.availableAt('gymA')).map((c) => c.id)).toContain(PRESS);
    expect((await phone.store.availableAt('gymB')).map((c) => c.id)).not.toContain(PRESS);

    const later = await start('2026-03-05');
    expect((await plan(later, '2026-03-05')).sets).toEqual([{ weight: 45, reps: 12 }, { weight: 95, reps: 11 }]);
    expect((await plan(later, '2026-03-05', { exerciseId: PRESS, machineId })).sets).toEqual([{ weight: 180, reps: 11 }]);
  });
});

describe('eight weeks of taking the first suggestion, and then again', () => {
  const USUAL = [
    BENCH, 'Dumbbell_Bench_Press', 'Incline_Dumbbell_Press', 'Wide-Grip_Lat_Pulldown', 'Seated_Cable_Rows', 'One-Arm_Dumbbell_Row', PRESS, 'Barbell_Squat', 'Lying_Leg_Curls',
    'Dumbbell_Shoulder_Press', 'Side_Lateral_Raise', 'Face_Pull', 'Dumbbell_Bicep_Curl', 'Hammer_Curls', 'Triceps_Pushdown', 'EZ-Bar_Skullcrusher',
    'Crunches', 'Hanging_Leg_Raise', 'Standing_Calf_Raises', 'Hyperextensions_Back_Extensions',
  ];
  const FIRST = '2026-03-02';
  const MORE_SMALL = ['Dead_Hang', 'Dumbbell_Shrug', 'Thigh_Abductor', 'Thigh_Adductor'];
  const BIG: Area[] = ['chest', 'back', 'legs', 'shoulders'];
  const SMALL: Area[] = ['abdominals', 'calves', 'forearms', 'lower back', 'traps', 'abductors', 'adductors'];
  const WHOLE: Area[] = [...BIG, 'biceps', 'triceps', ...SMALL];

  interface Taken { day: number; area: Area; exerciseId: string; isNew: boolean }

  /** Takes the first one, or the New one when `takesNew`, until the workout has enough. */
  async function play(usual: string[], weekdays: readonly number[], perWorkout: number, { takesNew = false, focuses = [] }: { takesNew?: boolean; focuses?: Focus[] } = {}): Promise<Taken[]> {
    const areas = new Map((await phone.store.candidates()).map(({ id, primary }) => [id, WHOLE.find((area) => AREAS[area].muscles.includes(primary[0]))!]));
    // The four weeks before, everything twice.
    const trained = new Map<Area, number>();
    for (const [i, exerciseId] of [...usual, ...usual].entries()) {
      const day = -2 - 2 * (i % 6) - (i < usual.length ? 0 : 14);
      const id = await start(addDays(FIRST, day));
      await log(id, [[50, 10]], { exerciseId });
      await phone.store.put('workouts', { id, ended_at: phone.clock });
      const area = areas.get(exerciseId)!;
      trained.set(area, Math.max(day, trained.get(area) ?? day));
    }
    const taken: Taken[] = [];
    for (const day of Array.from({ length: 8 }, (_, week) => weekdays.map((weekday) => 7 * week + weekday)).flat()) {
      const id = await start(addDays(FIRST, day));
      // Each focus has its own day of the week.
      const focus = focuses[weekdays.indexOf(day % 7)] ?? null;
      await phone.store.put('workouts', { id, focus });
      for (let i = 0; i < perWorkout; i++) {
        const picks = await next(id, addDays(FIRST, day));
        expect(picks).toHaveLength(3);
        const known = picks.filter((pick) => !pick.isNew).map((pick) => areas.get(pick.exerciseId)!);
        // On a day for some muscles they fill up what has nothing else left.
        if (!focus) expect(known.filter((area) => SMALL.includes(area)).length, `day ${day}, after ${i}`).toBeLessThanOrEqual(i < 2 ? 0 : 1);
        const rested = (area: Area): number => day - trained.get(area)!;
        if (!focus && rested(known[0]) < 2) expect(BIG.filter((area) => rested(area) >= 2), `rested on day ${day}, after ${i}`).toEqual([]);
        const { exerciseId, isNew } = (takesNew && picks.find((pick) => pick.isNew)) || picks[0];
        const area = areas.get(exerciseId)!;
        await log(id, [[50, 10]], { exerciseId });
        trained.set(area, day);
        taken.push({ day, area, exerciseId, isNew });
      }
      await phone.store.put('workouts', { id, ended_at: phone.clock });
    }
    return taken;
  }

  /** The most days without an area, from the day before the first to the day after the last. */
  function longestWithout(taken: Taken[], area: Area): number {
    const days = [-1, ...new Set(taken.filter((one) => one.area === area).map(({ day }) => day)), 56];
    return Math.max(...days.slice(1).map((day, i) => day - days[i]));
  }

  const DAILY = [0, 1, 2, 3, 4, 5, 6];
  const FOUR = [0, 1, 3, 4];
  const THREE = [0, 2, 4];
  it.each([
    ['daily with 4', DAILY, 4, 3], ['4 days a week with 5', FOUR, 5, 3], ['3 days a week with 5', THREE, 5, 3], ['3 days a week with 8', THREE, 8, 3],
    ['daily with 4', DAILY, 4, 7], ['4 days a week with 5', FOUR, 5, 7], ['3 days a week with 5', THREE, 5, 7], ['3 days a week with 8', THREE, 8, 7],
  ] as const)('%s trains everything in time: %j, %i each, %i small areas', async (_, days, perWorkout, small) => {
    const usual = small === 3 ? USUAL : [...USUAL, ...MORE_SMALL];
    const taken = await play(usual, days, perWorkout);
    expect(taken.some(({ isNew }) => isNew)).toBe(false);
    for (const area of BIG) expect(longestWithout(taken, area), area).toBeLessThanOrEqual(7);
    const has = small === 3 ? (['abdominals', 'calves', 'lower back'] as const) : SMALL;
    // With 3 days of 5 there is one place left a day beside the big ones, which is too few for 7 small areas and the arms.
    if (small === 3 || days !== THREE || perWorkout !== 5) for (const area of has) expect(longestWithout(taken, area), area).toBeLessThanOrEqual(14);
    // They take turns: all are used, and never the same one twice in a row.
    if (small === 3) expect(new Set(taken.map(({ exerciseId }) => exerciseId))).toEqual(new Set(usual));
    for (const area of [...BIG, 'biceps', 'triceps', 'abdominals'] as Area[]) {
      const order = taken.filter((one) => one.area === area).map(({ exerciseId }) => exerciseId);
      for (let i = 1; i < order.length; i++) expect(order[i], area).not.toBe(order[i - 1]);
    }
  }, 60_000);

  it.each([[5, 35], [6, 21], [7, 7]])('one day a week with %i trains the big ones each time, and the arms every %i days', async (perWorkout, most) => {
    const taken = await play(USUAL, [0], perWorkout);
    for (const area of BIG) expect(longestWithout(taken, area), area).toBeLessThanOrEqual(7);
    for (const area of ['biceps', 'triceps'] as const) expect(longestWithout(taken, area), area).toBeLessThanOrEqual(most);
  }, 60_000);

  it.each([
    ['legs', ['legs', 'legs', 'legs', 'legs'], SMALL], ['pull', ['back', 'back', 'back', 'back'], ['biceps']],
    ['push', ['chest', 'chest', 'shoulders', 'shoulders'], ['triceps']], ['upper', ['back', 'back', 'chest', 'shoulders'], ['biceps', 'triceps', 'chest', 'shoulders']],
  ] as const)('a %s day has %j first, and then another', async (focus, big, others) => {
    // The same muscles were trained three or four days before.
    const taken = await play([...USUAL, ...MORE_SMALL, 'Romanian_Deadlift', 'Pullups'], [0, 3], 5, { focuses: [focus, focus] });
    for (const day of new Set(taken.map((one) => one.day))) {
      const areas = taken.filter((one) => one.day === day).map(({ area }) => area);
      expect(areas.slice(0, 4).sort(), `day ${day}`).toEqual(big);
      expect(others, `day ${day}`).toContain(areas[4]);
    }
  }, 60_000);

  // Three days are too few for an arm to be past its gap, so with Monday and Thursday the first week has only one.
  it.each([[[0, 4], 0], [[1, 4], 0], [[0, 3], 10]] as const)('upper days on %j have biceps and triceps at most 7 days apart, from day %i', async (weekdays, from) => {
    const taken = await play([...USUAL, ...MORE_SMALL], weekdays, 5, { focuses: ['upper', 'upper'] });
    for (const area of ['biceps', 'triceps'] as const) {
      const days = taken.filter((one) => one.area === area && one.day >= from).map(({ day }) => day);
      expect(days[0] - from, area).toBeLessThanOrEqual(7);
      for (let i = 1; i < days.length; i++) expect(days[i] - days[i - 1], area).toBeLessThanOrEqual(7);
    }
  }, 60_000);

  it('full body days twice a week have calves and abs on several of them', async () => {
    const taken = await play([...USUAL, ...MORE_SMALL], [0, 3], 6, { focuses: ['full', 'full'] });
    const daysWith = (area: Area) => new Set(taken.filter((one) => one.area === area).map(({ day }) => day)).size;
    for (const area of ['calves', 'abdominals'] as const) expect(daysWith(area), `${area} on ${daysWith(area)} days`).toBeGreaterThanOrEqual(4);
    for (const area of ['biceps', 'triceps'] as const) expect(longestWithout(taken, area), area).toBeLessThanOrEqual(14);
  }, 60_000);

  it('fills what is missing with one new exercise each time', async () => {
    const missing = ['Incline_Dumbbell_Press', 'Face_Pull', 'Crunches', 'Hanging_Leg_Raise', 'Standing_Calf_Raises'];
    const taken = await play(USUAL.filter((id) => !missing.includes(id)), THREE, 5, { takesNew: true });
    // The most common one for each: a crunch, a calf raise on a machine, an incline press and a face pull.
    const fresh = taken.filter(({ isNew }) => isNew);
    expect(fresh.map(({ day }) => day)).toEqual([0, 2, 4, 7]);
    expect(fresh.map(({ exerciseId }) => exerciseId).sort()).toEqual(['Crunches', 'Face_Pull', 'Incline_Dumbbell_Press', 'Standing_Calf_Raises']);
    // They are ordinary ones from then on.
    for (const { exerciseId } of fresh) expect(taken.filter((one) => one.exerciseId === exerciseId).length, exerciseId).toBeGreaterThan(1);
  }, 60_000);
});

describe('steady weeks', () => {
  it('climb a rep at a time, then a step, and count as records', async () => {
    await log(await start('2026-03-02'), [[45, 12], [100, 10]]);
    const tops: Done[] = [];
    for (let i = 1; i <= 5; i++) tops.push((await follow(addDays('2026-03-02', 3 * i)))[1]);
    expect(tops.map(([weight, reps]) => [weight, reps])).toEqual([[100, 11], [100, 12], [105, 8], [105, 9], [105, 10]]);

    const history = await phone.store.history({ exerciseId: BENCH, machineId: null }, 'lb');
    const before = history.slice(0, -1).flatMap((session) => session.sets);
    expect(isRecord(before, { weight: 105, reps: 10 })).toBe(true);
    expect(isRecord(before, { weight: 100, reps: 12 })).toBe(false);
  });

  it('teach the reminders when workouts are', async () => {
    for (let i = 0; i < 5; i++) await log(await start(addDays('2026-03-02', 3 * i)), [[100, 10]]);
    await start('2026-03-15');                            // opened, but nothing logged
    const starts = await phone.store.workoutStarts();
    expect(starts).toHaveLength(5);
    const [first] = planReminders({
      now: { date: '2026-03-14', minute: 9 * 60 }, workoutDates: starts.map((s) => s.date),
      usual: usualTime(starts.filter((s) => !s.imported).map(() => 18 * 60)),
      settings: { weeklyGoal: 1, daysOff: 3, fixedMinute: null }, quietUntil: null,
    });
    expect(first).toEqual({ date: '2026-03-17', minute: 16 * 60, forDate: '2026-03-17', reason: 'days-off', days: 3 });
  });
});

describe('the app restarting in mid-workout', () => {
  it('gives the same plan and the next set of it', async () => {
    await log(await start('2026-03-02'), [[45, 12], [100, 12], [80, 10]]);
    const w = await start('2026-03-05');
    const atStart = await plan(w, '2026-03-05');
    expect(atStart.sets).toEqual([{ weight: 45, reps: 12 }, { weight: 105, reps: 8 }, { weight: 80, reps: 10 }]);

    await log(w, [[45, 12, 12], [110, 8, 8]]);
    const restarted = createStore(phone.db, { now: () => phone.clock++, newId: () => 'unused' });
    expect((await restarted.openWorkout())?.id).toBe(w);
    const again = await plan(w, '2026-03-05', {}, { ...phone, store: restarted });
    expect(again).toEqual(atStart);
    // The 5 lb more on the last set carries over.
    expect(nextPlanned(again.sets, [{ weight: 45, reps: 12 }, { weight: 110, reps: 8 }])).toEqual({ weight: 85, reps: 10 });
  });
});

describe('a long break and the way back', () => {
  it('goes lighter, climbs a step each time, then progresses as usual', async () => {
    await log(await start('2026-01-05'), [[50, 10], [135, 8]]);
    const today = '2026-05-10';                           // 125 days later
    const w = await start(today);
    const lighter = await plan(w, today);
    // 70% of 50 is less than the empty bar.
    expect(lighter).toMatchObject({
      mode: 'lighter', daysAway: 125, sets: [{ weight: 45, reps: 10 }, { weight: 95, reps: 8 }],
    });
    await log(w, lighter.sets.map(({ weight, reps }): Done => [weight, reps, reps]));

    const tops: number[] = [];
    for (let i = 1; i <= 8; i++) tops.push((await follow(addDays(today, 3 * i)))[1][0]);
    expect(tops).toEqual([100, 105, 110, 115, 120, 125, 130, 135]);
    const after = await start(addDays(today, 27));
    expect(await plan(after, addDays(today, 27))).toMatchObject({ mode: 'progress', sets: [{}, { weight: 135, reps: 9 }] });
  });
});

describe('breaks by muscle', () => {
  const [DUMBBELL, PULLDOWN, ROW, CURL] =
    ['Dumbbell_Bench_Press', 'Wide-Grip_Lat_Pulldown', 'Bent_Over_Barbell_Row', 'Barbell_Curl'];
  const first = '2026-01-05';
  const today = addDays(first, 42);
  /** Something each week, up to the week before today. */
  const weekly = async (exerciseId: string): Promise<void> => {
    for (let days = 7; days < 42; days += 7) await log(await start(addDays(first, days)), [[60, 10]], { exerciseId });
  };

  it('repeat the last bench while the chest was kept up, then go on as usual', async () => {
    await log(await start(first), [[45, 12], [135, 8]]);
    await weekly(DUMBBELL);
    const w = await start(today);
    const again = await plan(w, today);
    expect(again).toMatchObject({
      mode: 'repeat', daysAway: 42, rested: 'exercise', sets: [{ weight: 45, reps: 12 }, { weight: 135, reps: 8 }],
    });
    await log(w, again.sets.map(({ weight, reps }): Done => [weight, reps, reps]));
    const next = addDays(today, 3);
    expect(await plan(await start(next), next))
      .toMatchObject({ mode: 'progress', sets: [{}, { weight: 135, reps: 9 }] });
  });

  it('bring back the old bench once the chest was trained again for 4 weeks', async () => {
    await log(await start(first), [[45, 12], [135, 8]]);
    const back = addDays(first, 40);
    for (let days = 0; days < 28; days += 7) {
      await log(await start(addDays(back, days)), [[60, 10]], { exerciseId: DUMBBELL });
    }
    const [before, on] = [addDays(back, 27), addDays(back, 28)];
    expect(await plan(await start(before), before))
      .toMatchObject({ mode: 'lighter', daysAway: 40, rested: 'muscle', sets: [{}, { weight: 120, reps: 8 }] });
    expect(await plan(await start(on), on))
      .toMatchObject({ mode: 'repeat', rested: 'exercise', sets: [{}, { weight: 135, reps: 8 }] });
  });

  it('go lighter with no chest at all, then climb back', async () => {
    await log(await start(first), [[45, 12], [135, 8]]);
    await weekly(ROW);
    const w = await start(today);
    const lighter = await plan(w, today);
    expect(lighter)
      .toMatchObject({ mode: 'lighter', daysAway: 42, rested: 'muscle', sets: [{}, { weight: 120, reps: 8 }] });
    // Other chest work earlier in the same workout does not end the break.
    await log(w, [[50, 10]], { exerciseId: DUMBBELL });
    expect(await plan(w, today)).toEqual(lighter);
    await log(w, lighter.sets.map(({ weight, reps }): Done => [weight, reps, reps]));
    const next = addDays(today, 3);
    expect(await plan(await start(next), next))
      .toMatchObject({ mode: 'comeback', sets: [{}, { weight: 125, reps: 8 }] });
  });

  it('take rows as keeping up a pulldown, but not a curl', async () => {
    const w = await start(first);
    const machineId = await machineOf(await log(w, [[120, 10]], { exerciseId: PULLDOWN }));
    await log(w, [[60, 10]], { exerciseId: CURL });
    await weekly(ROW);
    const back = await start(today);
    expect(await plan(back, today, { exerciseId: PULLDOWN, machineId }))
      .toMatchObject({ mode: 'repeat', rested: 'exercise', sets: [{ weight: 120, reps: 10 }] });
    expect(await plan(back, today, { exerciseId: CURL }))
      .toMatchObject({ mode: 'lighter', rested: 'muscle', sets: [{ weight: 55, reps: 10 }] });
  });
});

describe('one exercise on machines at two gyms', () => {
  it('keeps their weights apart, but not their breaks', async () => {
    const atA = { exerciseId: PRESS, machineId: await machineOf(await log(await start('2026-01-05'), [[200, 10]], { exerciseId: PRESS })) };
    let last = '';
    for (let i = 1; i <= 11; i++) {
      last = await log(await start(addDays('2026-01-05', 4 * i), 'gymB'), [[120, 10]], { exerciseId: PRESS });
    }
    const atB = { exerciseId: PRESS, machineId: await machineOf(last) };
    expect(atB.machineId).not.toBe(atA.machineId);

    const today = addDays('2026-01-05', 47);
    expect(await plan(await start(today), today, atA))
      .toMatchObject({ mode: 'progress', daysAway: 4, sets: [{ weight: 200, reps: 11 }] });
    expect((await plan(await start(today, 'gymB'), today, atB)).sets).toEqual([{ weight: 120, reps: 11 }]);
  });

  it('goes lighter at the first after a break from both, though the second was used since', async () => {
    const machineId = await machineOf(await log(await start('2026-01-05'), [[200, 10]], { exerciseId: PRESS }));
    for (const days of [40, 43]) {
      await log(await start(addDays('2026-01-05', days), 'gymB'), [[120, 10]], { exerciseId: PRESS });
    }
    const today = addDays('2026-01-05', 46);
    expect(await plan(await start(today), today, { exerciseId: PRESS, machineId }))
      .toMatchObject({ mode: 'lighter', daysAway: 40, sets: [{ weight: 180, reps: 10 }] });
  });
});

describe('a machine used for the first time', () => {
  const machine = (id: string, more: Record<string, string | number> = {}) =>
    phone.store.put('machines', { id, exercise_id: PRESS, name: id, ...more });
  const on = (machineId: string) => ({ exerciseId: PRESS, machineId });

  it('starts from a guess that follows the reps, sets no record, and then has its own history', async () => {
    await machine('A');
    await machine('B');
    await log(await start('2026-03-02'), [[100, 12], [140, 10]], on('A'));

    const w = await start('2026-03-05', 'gymB');
    const guess = await plan(w, '2026-03-05', on('B'));
    expect(guess).toMatchObject({ mode: 'guess', sets: [{ weight: 110, reps: 10 }] });
    const logged: { weight: number; reps: number }[] = [];
    for (const [reps, next] of [[13, 115], [12, 120], [8, 115], [10, 115]]) {
      const { weight } = nextAfterGuess(guess.sets[0], logged, { step: 5 });
      logged.push({ weight, reps });
      await log(w, [[weight, reps, 10]], on('B'));
      // The guess stays while the workout goes on.
      expect(await plan(w, '2026-03-05', on('B'))).toEqual(guess);
      expect(nextAfterGuess(guess.sets[0], logged, { step: 5 })).toEqual({ weight: next, reps: 10 });
    }

    // Records are kept for each machine, so the first time on B sets none.
    const doneOnB = async (exceptWorkoutId: string) =>
      (await phone.store.history({ ...on('B'), exceptWorkoutId }, 'lb')).flatMap((session) => session.sets);
    expect(await doneOnB(w)).toEqual([]);
    expect(logged.map((set) => isRecord([], set))).toEqual([false, false, false, false]);

    const later = await start('2026-03-08', 'gymB');
    expect(await plan(later, '2026-03-08', on('B'))).toMatchObject({
      mode: 'progress', sets: [{ weight: 110, reps: 13 }, { weight: 115, reps: 12 }, { weight: 120, reps: 9 }, { weight: 115, reps: 10 }],
    });
    // A record on B, although A had 140 x 10.
    expect(isRecord(await doneOnB(later), { weight: 125, reps: 8 })).toBe(true);
    expect(isRecord(await doneOnB(later), { weight: 120, reps: 8 })).toBe(false);
  });

  it('is guessed for before it is added, in its own unit and above its empty weight', async () => {
    await machine('A');
    await log(await start('2026-03-02'), [[140, 10]], on('A'));
    const w = await start('2026-03-05', 'gymB');
    const { store } = phone;
    expect(await store.lastElsewhere({ exerciseId: PRESS, machineId: null }, 'lb')).toMatchObject({ sets: [{ weight: 140 }] });
    // At the gym, as the exercise screen finds a machine there.
    for (const [id, more] of [['B', { unit: 'kg' }], ['C', { plates: 1, empty_weight: 118, empty_unit: 'lb' }]] as const) {
      await machine(id, more);
      await store.put('machine_gyms', { machine_id: id, gym_id: 'gymB' });
    }
    expect(await plan(w, '2026-03-05', on('B'))).toMatchObject({ mode: 'guess', sets: [{ weight: 50, reps: 10 }] });
    expect(await plan(w, '2026-03-05', on('C'))).toMatchObject({ mode: 'guess', sets: [{ weight: 118, reps: 10 }] });
  });

  it('leaves the first machine its own numbers after 6 months on the second', async () => {
    await machine('A');
    await machine('B');
    await log(await start('2026-01-05'), [[140, 10]], on('A'));
    let date = '2026-01-05';
    for (let week = 1; week <= 26; week++) {
      date = addDays('2026-01-05', 7 * week);
      await log(await start(date, 'gymB'), [[Math.min(180, 110 + 5 * Math.floor(week / 1.5)), 10]], on('B'));
    }
    const today = addDays(date, 3);
    expect(await plan(await start(today, 'gymB'), today, on('B'))).toMatchObject({ sets: [{ weight: 180, reps: 11 }] });
    expect(await plan(await start(today), today, on('A')))
      .toMatchObject({ mode: 'progress', sets: [{ weight: 140, reps: 11 }] });
  });
});

describe('plates', () => {
  it('are shown for one machine of an exercise, whose empty weight is the least suggested', async () => {
    const atGym = async (name: string, more: Record<string, string | number> = {}): Promise<string> => {
      const machineId = await phone.store.put('machines', { exercise_id: PRESS, name, ...more });
      await log(await start('2026-01-05'), [[80, 10], [200, 10]], { exerciseId: PRESS, machineId });
      return machineId;
    };
    const loaded = await atGym('Press 1', { plates: 1, empty_weight: 75, empty_unit: 'lb' });
    const stack = await atGym('Press 2');
    const exercise = (await phone.store.get<ExerciseSetup>('exercises', PRESS))!;
    const shown = (await phone.store.machinesAt(PRESS, 'gymA'))
      .map((machine) => [machine.id, setupFor(exercise, machine, 'lb').plates]);
    expect(shown).toEqual([[loaded, true], [stack, false]]);

    const today = '2026-05-10';                           // 125 days later, so 70%
    const w = await start(today);
    const { sets } = await plan(w, today, { exerciseId: PRESS, machineId: loaded });
    expect(sets.map((set) => set.weight)).toEqual([75, 140]);
    expect(platesPerSide(sets[1].weight, 75, DEFAULT_PLATES.lb)).toEqual({ plates: [25, 5, 2.5], total: 140 });
    const { sets: onStack } = await plan(w, today, { exerciseId: PRESS, machineId: stack });
    expect(onStack.map((set) => set.weight)).toEqual([55, 140]);
  });
});

describe('kilograms and pounds', () => {
  it('suggests weights that can be loaded, whichever unit they were lifted in', async () => {
    await log(await start('2026-03-02'), [[20, 12], [60, 10]], { unit: 'kg' });
    const w = await start('2026-03-05');
    const { sets } = await plan(w, '2026-03-05');
    expect(sets).toEqual([{ weight: 45, reps: 12 }, { weight: 130, reps: 11 }]);
    expect(platesPerSide(sets[1].weight, 45, DEFAULT_PLATES.lb).total).toBe(130);
    expect((await plan(w, '2026-03-05', { unit: 'kg' })).sets).toEqual([{ weight: 20, reps: 12 }, { weight: 60, reps: 11 }]);

    // The history itself stays exact.
    const [{ sets: exact }] = await phone.store.history({ exerciseId: BENCH, machineId: null }, 'lb');
    expect(exact[1].weight).toBeCloseTo(132.277, 3);
  });

  it('never suggests less than the empty weight of a machine marked in kg', async () => {
    const machineId = await phone.store.put('machines', {
      exercise_id: PRESS, name: 'Press 1', plates: 1, empty_weight: 17, empty_unit: 'kg',
    });
    const what = { exerciseId: PRESS, machineId };
    await log(await start('2026-03-02'), [[17, 10]], { ...what, unit: 'kg' });
    expect((await plan(await start('2026-03-05'), '2026-03-05', what)).sets).toEqual([{ weight: 37.5, reps: 11 }]);
  });

  it('uses the unit and step of a machine marked in kg', async () => {
    const machineId = await phone.store.put('machines', {
      exercise_id: PRESS, name: 'Press 1', unit: 'kg', step: 7, step_unit: 'kg',
    });
    const what = { exerciseId: PRESS, machineId };
    await log(await start('2026-03-02'), [[70, 12]], { ...what, unit: 'kg' });
    expect((await plan(await start('2026-03-05'), '2026-03-05', what)).sets).toEqual([{ weight: 77, reps: 8 }]);
  });
});

describe('timed holds', () => {
  it('grow by 5 seconds, and shrink after a break', async () => {
    const holdFor = (workoutId: string, seconds: number) => phone.store.logSet({
      workoutId, exerciseId: HANG, machineId: null, weight: 0, unit: 'lb', reps: null, seconds, suggestedReps: null,
    });
    const first = await start('2026-03-02');
    await holdFor(first, 40);
    await holdFor(first, 30);

    const suggested = async (workoutId: string, today: LocalDate) => {
      return suggestHold({
        last: (await phone.store.holds({ exerciseId: HANG, machineId: null, exceptWorkoutId: workoutId })).at(-1)!,
        exerciseDates: await phone.store.exerciseDates(HANG, workoutId),
        muscleDates: await phone.store.muscleDates(HANG, workoutId),
        today,
      }).seconds;
    };
    const second = await start('2026-03-05');
    expect(await suggested(second, '2026-03-05')).toBe(45);
    expect(isHoldRecord([40, 30], 45)).toBe(true);
    await holdFor(second, 45);
    expect(await suggested(second, '2026-03-05')).toBe(45);
    expect(await suggested(await start('2026-05-10'), '2026-05-10')).toBe(35);
  });
});

const fitnotes: FitnotesData = {
  exercises: [
    { id: 1, name: 'Flat Press', measure: 'reps', sets: 2 },
    { id: 2, name: 'Seated Press', measure: 'reps', sets: 1 },
  ],
  sets: [
    { id: 1, exerciseId: 1, date: '2026-03-02', weightLb: 95, reps: 12, seconds: null },
    { id: 2, exerciseId: 1, date: '2026-03-02', weightLb: 115, reps: 9, seconds: null },
    { id: 3, exerciseId: 2, date: '2026-03-02', weightLb: 180, reps: 10, seconds: null },
  ],
  bodyWeights: [],
};

describe('a FitNotes import, then new workouts', () => {
  it('goes on from the imported sets, on a machine once it is attached', async () => {
    const choices = new Map([[1, BENCH], [2, PRESS]]);
    await importFitnotes(phone.db, fitnotes, choices, 'UTC');
    const w = await start('2026-03-05');
    expect((await plan(w, '2026-03-05')).sets).toEqual([{ weight: 95, reps: 12 }, { weight: 115, reps: 10 }]);
    expect(await phone.store.workoutStarts()).toMatchObject([{ imported: true }]);

    // The old machine has no gym, so it is not used until the owner joins the new one to it.
    const [imported] = await phone.store.machinesAt(PRESS, null);
    const unnamed = await machineOf(await log(w, [[190, 8]], { exerciseId: PRESS }));
    expect(unnamed).not.toBe(imported.id);
    await phone.store.mergeMachines(unnamed, imported.id);
    expect(await phone.store.machinesAt(PRESS, null)).toEqual([]);
    expect(await phone.store.machinesAt(PRESS, 'gymA')).toMatchObject([{ id: imported.id, name: 'Seated Press' }]);
    const what = { exerciseId: PRESS, machineId: imported.id };
    expect(await plan(w, '2026-03-05', what)).toMatchObject({ sets: [{ weight: 180, reps: 11 }] });

    // A later backup adds its new sets to the same machine.
    const more = { ...fitnotes, sets: [...fitnotes.sets, { ...fitnotes.sets[2], id: 4, date: '2026-03-04', weightLb: 185 }] };
    expect(await importFitnotes(phone.db, more, choices, 'UTC')).toMatchObject({ sets: 1 });
    expect((await plan(w, '2026-03-05', what)).sets).toEqual([{ weight: 185, reps: 11 }]);
    // Sets logged without a machine still go to it.
    const later = await start('2026-03-08');
    await log(later, [[185, 11]], { exerciseId: PRESS });
    expect((await plan(await start('2026-03-10'), '2026-03-10', what)).sets).toEqual([{ weight: 185, reps: 12 }]);
  });
});

describe('a FitNotes import of two machines of one exercise', () => {
  it('keeps them apart, by the names the owner gave them there', async () => {
    const press = (id: number, exerciseId: number, date: LocalDate, weightLb: number) =>
      ({ id, exerciseId, date, weightLb, reps: 10, seconds: null });
    const backup: FitnotesData = {
      exercises: [
        { id: 7, name: 'Leg Press Blue', measure: 'reps', sets: 2 },
        { id: 8, name: 'Leg Press Red', measure: 'reps', sets: 1 },
      ],
      sets: [press(1, 7, '2026-03-02', 180), press(2, 8, '2026-03-04', 250), press(3, 7, '2026-03-06', 185)],
      bodyWeights: [],
    };
    const choices = new Map([[7, PRESS], [8, PRESS]]);
    await importFitnotes(phone.db, backup, choices, 'UTC');
    const [blue, red] = await phone.store.machinesAt(PRESS, null);
    expect([blue.name, red.name]).toEqual(['Leg Press Blue', 'Leg Press Red']);

    // Each goes on from its own last time, and is at a gym once used there.
    const w = await start('2026-03-09');
    const top = async (machineId: string) => (await plan(w, '2026-03-09', { exerciseId: PRESS, machineId })).sets;
    expect(await top(blue.id)).toEqual([{ weight: 185, reps: 11 }]);
    expect(await top(red.id)).toEqual([{ weight: 250, reps: 11 }]);
    await log(w, [[185, 11, 11]], { exerciseId: PRESS, machineId: blue.id });
    expect((await phone.store.machinesAt(PRESS, 'gymA')).map((m) => m.id)).toEqual([blue.id]);
    expect((await phone.store.machinesAt(PRESS, null)).map((m) => m.id)).toEqual([red.id]);

    // The owner used the other without picking it, then joins the two. The name stays.
    const unnamed = await machineOf(await log(w, [[255, 8]], { exerciseId: PRESS }));
    await phone.store.mergeMachines(unnamed, red.id);
    expect((await phone.store.machinesAt(PRESS, 'gymA')).map((m) => m.name)).toEqual(['Leg Press Blue', 'Leg Press Red']);

    // A later backup adds to each, and changes no name.
    await phone.store.put('machines', { id: blue.id, name: 'Blue' });
    const later = { ...backup, sets: [...backup.sets, press(4, 7, '2026-03-10', 190), press(5, 8, '2026-03-10', 260)] };
    expect(await importFitnotes(phone.db, later, choices, 'UTC')).toMatchObject({ sets: 2 });
    const weights = async (machineId: string) => (await phone.store.history({ exerciseId: PRESS, machineId }, 'lb'))
      .map((session) => session.sets.map((set) => set.weight));
    expect(await weights(blue.id)).toEqual([[180], [185], [185], [190]]);
    expect(await weights(red.id)).toEqual([[250], [255], [260]]);
    expect((await phone.store.machinesAt(PRESS, 'gymA')).map((m) => m.name)).toEqual(['Blue', 'Leg Press Red']);

    const restored = await newPhone('two');
    await importJson(restored.db, await exportJson(phone.db));
    expect(await exportJson(restored.db)).toBe(await exportJson(phone.db));
  });
});

describe('two phones', () => {
  it('end up the same after both changed things offline', async () => {
    const one = phone;
    const named = await one.store.put('machines', { exercise_id: PRESS, name: 'Press 1' });
    await one.store.put('machine_gyms', { machine_id: named, gym_id: 'gymA' });
    const spare = await one.store.put('machines', { exercise_id: PRESS, name: 'Press 2' });
    await log(await start('2026-03-02'), [[200, 10]], { exerciseId: PRESS, machineId: named });
    await log(await start('2026-03-02'), [[210, 10]], { exerciseId: PRESS, machineId: spare });

    // A new phone, seeded before the backup is restored.
    const two = await newPhone('two');
    await two.store.seedLibrary();
    await importJson(two.db, await exportJson(one.db));
    expect(await exportJson(two.db)).toBe(await exportJson(one.db));

    // Offline. The second phone's changes come later.
    two.clock = one.clock + 1000;
    const pulldown = 'Wide-Grip_Lat_Pulldown';
    await one.store.put('exercise_gyms', { exercise_id: BENCH, gym_id: 'gymA', available: 0 });
    await one.store.mergeMachines(spare, named);
    const onOne = await start('2026-03-05', 'gymA', one);
    await log(onOne, [[100, 10]], { exerciseId: pulldown }, one);

    const onTwo = await start('2026-03-06', 'gymA', two);
    await log(onTwo, [[95, 10]], {}, two);
    await log(onTwo, [[110, 10]], { exerciseId: pulldown }, two);
    await log(onTwo, [[220, 10]], { exerciseId: PRESS, machineId: spare }, two);

    // Both files are written before either is read.
    const [fromOne, fromTwo] = [await exportJson(one.db), await exportJson(two.db)];
    await importJson(one.db, fromTwo);
    await importJson(two.db, fromOne);
    expect(await exportJson(two.db)).toBe(await exportJson(one.db));

    for (const { store } of [one, two]) {
      // Logged after it was hidden, so it is there.
      expect((await store.availableAt('gymA')).map((c) => c.id)).toContain(BENCH);
      // Both made the unnamed machine, which is one machine with the sets of both.
      const unnamed = await store.machinesAt(pulldown, 'gymA');
      expect(unnamed).toHaveLength(1);
      const weights = async (exerciseId: string, machineId: string) =>
        (await store.history({ exerciseId, machineId }, 'lb')).map((s) => s.sets.map((set) => set.weight));
      expect(await weights(pulldown, unnamed[0].id)).toEqual([[100], [110]]);
      // The set logged on the machine that the other phone merged is on the joined one.
      expect((await store.machinesAt(PRESS, 'gymA')).map((m) => m.id)).toEqual([named]);
      expect(await weights(PRESS, named)).toEqual([[200], [210], [220]]);
    }
  });

  describe('one of them out of date, without the machine the other made', () => {
    const usual = `um|${PRESS}|gymA`;
    let two: Phone;

    beforeEach(async () => {
      two = await newPhone('two');
      await importJson(two.db, await exportJson(phone.db));
      await log(await start('2026-03-02'), [[200, 10]], { exerciseId: PRESS });
    });

    /** The second phone logs later, making the same machine, and then both get the changes of the other. */
    async function logAndMerge(): Promise<void> {
      two.clock = phone.clock + 1000;
      const set = await log(await start('2026-03-05', 'gymA', two), [[210, 10]], { exerciseId: PRESS }, two);
      expect(await machineOf(set, two)).toBe(usual);
      const [fromOne, fromTwo] = [await exportJson(phone.db), await exportJson(two.db)];
      await importJson(phone.db, fromTwo);
      await importJson(two.db, fromOne);
      expect(await exportJson(two.db)).toBe(await exportJson(phone.db));
    }

    const weights = async (store: Store, machineId: string) =>
      (await store.history({ exerciseId: PRESS, machineId }, 'lb')).map((s) => s.sets.map((set) => set.weight));

    it('keeps what the owner gave the machine', async () => {
      const given = {
        name: 'Press 1', note: 'seat 4', unit: 'kg', step: 7, step_unit: 'kg', plates: 1, empty_weight: 20, empty_unit: 'kg',
      };
      await phone.store.put('machines', { id: usual, ...given });
      await logAndMerge();
      for (const { store } of [phone, two]) {
        expect(await store.machinesAt(PRESS, 'gymA')).toEqual([{ id: usual, ...given }]);
        expect(await weights(store, usual)).toEqual([[200], [210]]);
      }
    });

    it('keeps the machine merged into another', async () => {
      const named = await phone.store.put('machines', { exercise_id: PRESS, name: 'Press 1' });
      await log(await start('2026-03-03'), [[205, 10]], { exerciseId: PRESS, machineId: named });
      await phone.store.mergeMachines(usual, named);
      await logAndMerge();
      for (const { store } of [phone, two]) {
        expect((await store.machinesAt(PRESS, 'gymA')).map((m) => m.id)).toEqual([named]);
        expect(await weights(store, named)).toEqual([[200], [205], [210]]);
      }
    });
  });

  it('agree on one machine when they merged two into each other', async () => {
    const one = phone;
    const w = await start('2026-03-02');
    for (const [id, weight] of [['a', 100], ['b', 200]] as const) {
      await one.store.put('machines', { id, exercise_id: PRESS, name: id });
      await log(w, [[weight, 10]], { exerciseId: PRESS, machineId: id });
    }
    const two = await newPhone('two');
    await importJson(two.db, await exportJson(one.db));
    await one.store.mergeMachines('a', 'b');
    await two.store.mergeMachines('b', 'a');
    const [fromOne, fromTwo] = [await exportJson(one.db), await exportJson(two.db)];
    await importJson(one.db, fromTwo);
    await importJson(two.db, fromOne);

    expect(await exportJson(two.db)).toBe(await exportJson(one.db));
    for (const { store } of [one, two]) {
      expect((await store.machinesAt(PRESS, 'gymA')).map((m) => m.id)).toEqual(['a']);
      const [session] = await store.history({ exerciseId: PRESS, machineId: 'b' }, 'lb');
      expect(session.sets.map((set) => set.weight)).toEqual([100, 200]);
    }
  });
});
