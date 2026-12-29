// The workout in progress: what has rested, what to do next and what is done.
import { daysBetween, toLocal } from '../core/dates';
import { groupRest } from '../core/groups';
import type { Focus, GroupRest } from '../core/groups';
import { suggestNext } from '../core/next';
import type { Candidate } from '../core/next';
import { isHoldRecord, isRecord } from '../core/records';
import type { Kind, LocalDate, Unit } from '../core/types';
import { convert } from '../core/units';
import { usesMachines } from '../data/store';
import type { LoggedSet, Store } from '../data/store';
import { machineNamer, musclesText } from './names';
import type { Title } from './names';
import { stillOpen } from './openWorkout';

export interface NextExercise extends Title {
  exerciseId: string;
  /** The one at this gym to go on with, or null when it has to be chosen or is not added yet. */
  machineId: string | null;
  muscles: string;
  /** Since this exercise was done, on any machine. Null if never. */
  daysAgo: number | null;
}

export interface DoneSet {
  id: string;
  weight: number;
  unit: Unit;
  reps: number | null;
  seconds: number | null;
  record: boolean;
}

export interface DoneExercise extends Title {
  exerciseId: string;
  machineId: string | null;
  muscles: string;
  sets: DoneSet[];
}

export interface Workout {
  startedAt: number;
  minutes: number;
  gymId: string | null;
  gymName: string | null;
  focus: Focus | null;
  rest: GroupRest[];
  next: NextExercise[];
  /** In the order started. */
  done: DoneExercise[];
}

interface WorkoutRow { gym_id: string | null; started_at: number; ended_at: number | null; focus: Focus | null }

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
  const { gym_id: gymId, started_at: startedAt, focus } = workout;
  const today = toLocal(now, timeZone).date;
  const [gym, all, available, history, sets, machines] = await Promise.all([
    gymId === null ? null : store.get<{ name: string }>('gyms', gymId),
    store.candidates(), store.availableAt(gymId), store.done(BEGINNING), store.setsOf(workoutId), store.machineNames(),
  ]);
  const nameOf = machineNamer(machines);
  const exercises = new Map(all.map((exercise) => [exercise.id, exercise]));
  // They come oldest first.
  const lastDone = new Map(history.map(({ exerciseId, date }) => [exerciseId, date]));

  async function toNext(exercise: Candidate): Promise<NextExercise> {
    const machine = gymId === null ? null : await store.usualMachine(exercise.id, gymId);
    const machineId = machine?.id ?? null;
    const last = lastDone.get(exercise.id);
    return {
      exerciseId: exercise.id, machineId, ...nameOf(exercise.name, machineId),
      muscles: musclesText({ primary: exercise.primary, secondary: [] }),
      // Travelling west can leave a workout dated after today, which counts as today.
      daysAgo: last === undefined ? null : Math.max(0, daysBetween(last, today)),
    };
  }

  async function toDone(own: LoggedSet[]): Promise<DoneExercise> {
    const { exercise_id: exerciseId, machine_id: machineId } = own[0];
    const exercise = exercises.get(exerciseId);
    return {
      exerciseId, machineId, ...nameOf(exercise?.name ?? 'Deleted exercise', machineId),
      muscles: exercise ? musclesText(exercise) : '',
      sets: await markRecords(store, workoutId, own),
    };
  }

  // After midnight, what this workout did no longer counts as done today, but it is still not offered again.
  const used = new Set(sets.map((set) => set.exercise_id));
  const picks = suggestNext({ available: available.filter(({ id }) => !used.has(id)), all, done: history, today, focus });
  const cards = new Map<string, LoggedSet[]>();
  for (const set of sets) {
    // Merged machines count as one.
    const machineId = set.machine_id && (machines.get(set.machine_id)?.id ?? set.machine_id);
    const key = JSON.stringify([set.exercise_id, machineId]);
    cards.set(key, [...cards.get(key) ?? [], { ...set, machine_id: machineId }]);
  }

  return {
    startedAt, minutes: minutesSince(startedAt, now), gymId, gymName: gym?.name ?? null, focus,
    rest: groupRest(all, history, today),
    next: await Promise.all(picks.map(({ exerciseId }) => toNext(exercises.get(exerciseId)!))),
    done: await Promise.all([...cards.values()].map(toDone)),
  };
}

/** Worked out again each time, so that it stays right after a set is changed or deleted. */
async function markRecords(store: Store, workoutId: string, sets: LoggedSet[]): Promise<DoneSet[]> {
  const of = { exerciseId: sets[0].exercise_id, machineId: sets[0].machine_id, exceptWorkoutId: workoutId };
  const unit = sets[0].unit ?? 'lb';
  // Sets without a machine, on an exercise that has become a machine since, have no history to compare with.
  const isLost = of.machineId === null
    && usesMachines((await store.get<{ kind: Kind }>('exercises', of.exerciseId))?.kind);
  const lifted = !isLost && sets.some((set) => set.reps !== null)
    ? (await store.history(of, unit)).flatMap((session) => session.sets) : [];
  const held = sets.some((set) => set.seconds !== null)
    ? (await store.holds(of)).flatMap((session) => session.seconds) : [];
  // The first day of an exercise has no records.
  const [knowsLifts, knowsHolds] = [lifted.some((set) => set.reps > 0), held.some((seconds) => seconds > 0)];

  return sets.map(({ id, weight: saved, unit: ownUnit, reps, seconds }) => {
    const set = { id, weight: saved ?? 0, unit: ownUnit ?? unit, reps, seconds };
    if (seconds !== null) {
      const record = knowsHolds && isHoldRecord(held, seconds);
      held.push(seconds);
      return { ...set, record };
    }
    const lift = { weight: convert(set.weight, set.unit, unit), reps: reps ?? 0 };
    const record = knowsLifts && isRecord(lifted, lift);
    lifted.push({ ...lift, suggestedReps: null });
    return { ...set, record };
  });
}

const DAYS: Record<Focus, string> = {
  push: 'Push day', pull: 'Pull day', legs: 'Leg day', upper: 'Upper body day', arms: 'Arm day', core: 'Core day', full: 'Full body day',
};

/** What stands above the minutes, such as "Push day at Gym A". */
export function dayText({ focus, gymName }: Pick<Workout, 'focus' | 'gymName'>): string {
  const day = focus ? DAYS[focus] : 'Workout';
  return gymName === null ? day : `${day} at ${gymName}`;
}

/** Null is any kind of day. */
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
