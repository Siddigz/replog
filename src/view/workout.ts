// The workout in progress: what has rested, what to do next and what is done.
import { toLocal } from '../core/dates';
import { groupRest } from '../core/groups';
import type { Focus, GroupRest } from '../core/groups';
import { HOME, isHome } from '../core/home';
import { MAX_PICKS, suggestNext } from '../core/next';
import type { Candidate, NextPick } from '../core/next';
import type { Kind, LocalDate } from '../core/types';
import { usesMachines } from '../data/store';
import type { LoggedSet, MachineName, Store } from '../data/store';
import { listGyms, withoutHome } from './gyms';
import { agoText, capital, machineNamer, musclesText } from './names';
import type { Title } from './names';
import { choicesAt } from './next';
import { stillOpen } from './openWorkout';
import { paceText, usualOf } from './pace';
import { withRecords } from './records';
import type { DoneSet } from './records';
import { Refused } from './refused';

export interface NextExercise extends Title {
  exerciseId: string;
  /** The one at this gym to go on with, or null when it has to be chosen or is not added yet. */
  machineId: string | null;
  /** Such as "Back, 6 days ago", with "little this week" when it is further up for that. */
  reason: string;
  /** For something that nothing they do trains. */
  isNew: boolean;
  /** Whether this place is known to have it. One that is New, or was done elsewhere or without saying where, can be not. */
  isHere: boolean;
}

export interface DoneExercise extends Title {
  exerciseId: string;
  machineId: string | null;
  muscles: string;
  sets: DoneSet[];
  /** The exercise was, so it cannot be opened. */
  isDeleted: boolean;
}

export interface Workout {
  /** Since the arrival at the gym, or else since Start. */
  startedAt: number;
  minutes: number;
  gymId: string | null;
  gymName: string | null;
  hasGyms: boolean;
  focus: Focus | null;
  rest: GroupRest[];
  next: NextExercise[];
  /** Such as "4 done, you usually do 6", or null when it is not known what is usual. */
  pace: string | null;
  /** At Home with nothing added, so nothing can be suggested. */
  isHomeEmpty: boolean;
  /** In the order started. */
  done: DoneExercise[];
}

interface WorkoutRow { started_at: number; ended_at: number | null; date: LocalDate; focus: Focus | null }

const BEGINNING: LocalDate = '0000-01-01';

export function minutesSince(startedAt: number, now: number): number {
  return Math.max(0, Math.floor((now - startedAt) / 60_000));
}

/** Null when the workout has ended or was removed. `most` is how many it gives to do next, of which the first three are shown. */
export async function readWorkout(
  store: Store, workoutId: string, now: number, timeZone: string, most = MAX_PICKS,
): Promise<Workout | null> {
  const workout = await store.get<WorkoutRow>('workouts', workoutId);
  if (!workout || workout.ended_at !== null) return null;
  const { focus } = workout;
  const gymId = await store.gymOf(workoutId);
  const startedAt = await store.atGymSince(workoutId) ?? workout.started_at;
  const today = toLocal(now, timeZone).date;
  const [gyms, all, available, list, home, places, before, starts, sets, machines, rows, notYet, lately] = await Promise.all([
    listGyms(store), store.candidates(), store.availableAt(gymId), store.listAt(gymId), store.listAt(HOME.id), store.placesOf(), store.done(BEGINNING, workoutId), store.workoutStarts(),
    store.setsOf(workoutId), store.machineNames(), store.list<{ id: string; kind: Kind }>('exercises'), store.daysBeforeImport(),
    store.doneLately(),
  ]);
  const onMachine = new Set(rows.filter(({ kind }) => usesMachines(kind)).map(({ id }) => id));
  const nameOf = machineNamer(machines);
  const exercises = new Map(all.map((exercise) => [exercise.id, exercise]));
  const here = new Set(available.map(({ id }) => id));

  async function toNext({ exerciseId, target, daysAgo, isNew, isLittle }: NextPick): Promise<NextExercise> {
    // One whose kind was changed can still have a machine from before.
    const machine = gymId !== null && onMachine.has(exerciseId) ? await store.usualMachine(exerciseId, gymId) : null;
    const machineId = machine?.id ?? null;
    return {
      exerciseId, machineId, ...nameOf(exercises.get(exerciseId)!.name, machineId),
      reason: `${capital(target)}, ${agoText(daysAgo, 'not done yet').toLowerCase()}${isLittle ? ', little this week' : ''}`, isNew, isHere: here.has(exerciseId),
    };
  }

  const current = [...new Set(sets.map((set) => set.exercise_id))];
  const picks = suggestNext({
    ...choicesAt(gymId, { all, available, list, home, places }),
    done: before, sets: lately.map((one) => (one.workoutId === workoutId ? { ...one, date: today } : one)), current, workouts: starts.filter(({ id }) => id !== workoutId).length, started: workout.date, today, focus, notYet, more: most - MAX_PICKS,
  });

  return {
    startedAt, minutes: minutesSince(startedAt, now), gymId, focus,
    gymName: gyms.find(({ id }) => id === gymId)?.name ?? null, hasGyms: withoutHome(gyms).length > 0,
    isHomeEmpty: isHome(gymId) && available.length === 0,
    // What was done in this workout counts as today, also after midnight, as it does for what to do next.
    rest: groupRest(all, [...before, ...current.map((exerciseId) => ({ exerciseId, date: today }))], today),
    next: await Promise.all(picks.map(toNext)),
    pace: paceText(current.length, usualOf(lately, exercises, { gymId, focus })),
    done: await readDone(store, sets, { exceptWorkoutId: workoutId }, { exercises, machines }),
  };
}

/** The quiet words under the reason, such as "New, if your gym has it". */
export function nextHint({ isNew, isHere }: Pick<NextExercise, 'isNew' | 'isHere'>): string | undefined {
  if (isHere) return isNew ? 'New' : undefined;
  return isNew ? 'New, if your gym has it' : 'If your gym has it';
}

/**
 * The exercises of a workout, given its sets. `known` says which other workouts a record is compared with: all others
 * for the one in progress, and those before it for an earlier one.
 */
export function readDone(
  store: Store, sets: LoggedSet[], known: { exceptWorkoutId: string } | { beforeWorkoutId: string },
  { exercises, machines }: { exercises: Map<string, Candidate>; machines: Map<string, MachineName> },
): Promise<DoneExercise[]> {
  const nameOf = machineNamer(machines);
  const cards = new Map<string, LoggedSet[]>();
  for (const set of sets) {
    // Merged machines count as one.
    const machineId = set.machine_id && (machines.get(set.machine_id)?.id ?? set.machine_id);
    const key = JSON.stringify([set.exercise_id, machineId]);
    cards.set(key, [...cards.get(key) ?? [], { ...set, machine_id: machineId }]);
  }
  return Promise.all([...cards.values()].map(async (own): Promise<DoneExercise> => {
    const { exercise_id: exerciseId, machine_id: machineId } = own[0];
    const exercise = exercises.get(exerciseId);
    return {
      exerciseId, machineId, ...nameOf(exercise?.name ?? 'Deleted exercise', machineId),
      muscles: exercise ? musclesText(exercise) : '',
      sets: await markRecords(store, own, known), isDeleted: exercise === undefined,
    };
  }));
}

async function markRecords(store: Store, sets: LoggedSet[], known: Parameters<typeof readDone>[2]): Promise<DoneSet[]> {
  const of = { exerciseId: sets[0].exercise_id, machineId: sets[0].machine_id, ...known };
  const unit = sets[0].unit ?? 'lb';
  // Sets without a machine, on an exercise that has become a machine since, have no history to compare with.
  const isLost = of.machineId === null
    && usesMachines((await store.get<{ kind: Kind }>('exercises', of.exerciseId))?.kind);
  const lifted = !isLost && sets.some((set) => set.reps !== null) ? await store.history(of, unit) : [];
  const held = !isLost && sets.some((set) => set.seconds !== null) ? await store.holds(of) : [];
  return withRecords(sets, lifted, held, unit);
}

const DAYS: Record<Focus, string> = {
  push: 'Push day', pull: 'Pull day', legs: 'Leg day', upper: 'Upper body day', arms: 'Arm day', core: 'Core day', full: 'Full body day',
};

/** What stands above the minutes, such as "Push day at Gym A". */
export function dayText({ focus, gymId, gymName }: Pick<Workout, 'focus' | 'gymId' | 'gymName'>): string {
  const day = focus ? DAYS[focus] : 'Workout';
  if (isHome(gymId)) return `${day} at home`;
  return gymName === null ? day : `${day} at ${gymName}`;
}

/** Null is any. */
export function setFocus(store: Store, workoutId: string, focus: Focus | null, now: number): Promise<void> {
  return store.transaction(async (inside) => {
    if (await stillOpen(inside, workoutId, now)) await inside.put('workouts', { id: workoutId, focus });
  });
}

/** Ends it now. One without sets is removed. Gives whether `reopenWorkout` can undo this. */
export function endWorkout(store: Store, workoutId: string, now: number): Promise<boolean> {
  return store.transaction(async (inside) => {
    if (!await stillOpen(inside, workoutId, now)) return false;
    const hasSets = (await inside.setsOf(workoutId)).length > 0;
    if (hasSets) await inside.put('workouts', { id: workoutId, ended_at: now });
    else await inside.remove('workouts', workoutId);
    return hasSets;
  });
}

/** Goes on with one that was ended a moment ago. Its rest and the reminders follow from it. */
export function reopenWorkout(store: Store, workoutId: string, now: number): Promise<void> {
  return store.transaction(async (inside) => {
    if (!await inside.get('workouts', workoutId)) throw new Refused('This workout was deleted');
    if ((await inside.openWorkouts()).some(({ id }) => id !== workoutId)) throw new Refused('Another workout is going on');
    await inside.put('workouts', { id: workoutId, ended_at: null });
    if (!await stillOpen(inside, workoutId, now)) throw new Refused('This workout ended too long ago');
  });
}
