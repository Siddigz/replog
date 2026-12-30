// The workout in progress: what has rested, what to do next and what is done.
import { daysBetween, toLocal } from '../core/dates';
import { groupRest } from '../core/groups';
import type { Focus, GroupRest } from '../core/groups';
import { isHome } from '../core/home';
import { suggestNext } from '../core/next';
import type { Candidate } from '../core/next';
import type { Kind, LocalDate } from '../core/types';
import { usesMachines } from '../data/store';
import type { LoggedSet, MachineName, Store } from '../data/store';
import { listGyms, withoutHome } from './gyms';
import { machineNamer, musclesText } from './names';
import type { Title } from './names';
import { stillOpen } from './openWorkout';
import { withRecords } from './records';
import type { DoneSet } from './records';

export interface NextExercise extends Title {
  exerciseId: string;
  /** The one at this gym to go on with, or null when it has to be chosen or is not added yet. */
  machineId: string | null;
  muscles: string;
  /** Since this exercise was done, on any machine. Null if never. */
  daysAgo: number | null;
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
  startedAt: number;
  minutes: number;
  gymId: string | null;
  gymName: string | null;
  hasGyms: boolean;
  focus: Focus | null;
  rest: GroupRest[];
  next: NextExercise[];
  /** At Home with nothing added, so nothing can be suggested. */
  isHomeEmpty: boolean;
  /** In the order started. */
  done: DoneExercise[];
}

interface WorkoutRow { started_at: number; ended_at: number | null; focus: Focus | null }

const BEGINNING: LocalDate = '0000-01-01';

export function minutesSince(startedAt: number, now: number): number {
  return Math.max(0, Math.floor((now - startedAt) / 60_000));
}

/** Null when the workout has ended or was removed. */
export async function readWorkout(
  store: Store, workoutId: string, now: number, timeZone: string,
): Promise<Workout | null> {
  const workout = await store.get<WorkoutRow>('workouts', workoutId);
  if (!workout || workout.ended_at !== null) return null;
  const { started_at: startedAt, focus } = workout;
  const gymId = await store.gymOf(workoutId);
  const today = toLocal(now, timeZone).date;
  const [gyms, all, available, history, sets, machines, rows] = await Promise.all([
    listGyms(store), store.candidates(), store.availableAt(gymId), store.done(BEGINNING), store.setsOf(workoutId), store.machineNames(),
    store.list<{ id: string; kind: Kind }>('exercises'),
  ]);
  const onMachine = new Set(rows.filter(({ kind }) => usesMachines(kind)).map(({ id }) => id));
  const nameOf = machineNamer(machines);
  const exercises = new Map(all.map((exercise) => [exercise.id, exercise]));
  // They come oldest first.
  const lastDone = new Map(history.map(({ exerciseId, date }) => [exerciseId, date]));

  async function toNext(exercise: Candidate): Promise<NextExercise> {
    // One whose kind was changed can still have a machine from before.
    const machine = gymId !== null && onMachine.has(exercise.id) ? await store.usualMachine(exercise.id, gymId) : null;
    const machineId = machine?.id ?? null;
    const last = lastDone.get(exercise.id);
    return {
      exerciseId: exercise.id, machineId, ...nameOf(exercise.name, machineId),
      muscles: musclesText({ primary: exercise.primary, secondary: [] }),
      // Travelling west can leave a workout dated after today, which counts as today.
      daysAgo: last === undefined ? null : Math.max(0, daysBetween(last, today)),
    };
  }

  // After midnight, what this workout did no longer counts as done today, but it is still not offered again.
  const used = new Set(sets.map((set) => set.exercise_id));
  const picks = suggestNext({ available: available.filter(({ id }) => !used.has(id)), all, done: history, today, focus });

  return {
    startedAt, minutes: minutesSince(startedAt, now), gymId, focus,
    gymName: gyms.find(({ id }) => id === gymId)?.name ?? null, hasGyms: withoutHome(gyms).length > 0,
    isHomeEmpty: isHome(gymId) && available.length === 0,
    rest: groupRest(all, history, today),
    next: await Promise.all(picks.map(({ exerciseId }) => toNext(exercises.get(exerciseId)!))),
    done: await readDone(store, sets, { exceptWorkoutId: workoutId }, { exercises, machines }),
  };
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

/** Ends it now. One without sets is removed. */
export function endWorkout(store: Store, workoutId: string, now: number): Promise<void> {
  return store.transaction(async (inside) => {
    if (!await stillOpen(inside, workoutId, now)) return;
    if ((await inside.setsOf(workoutId)).length === 0) await inside.remove('workouts', workoutId);
    else await inside.put('workouts', { id: workoutId, ended_at: now });
  });
}
