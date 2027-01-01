// Looking back at earlier workouts, and correcting them.
import { daysBetween, mondayOf, toLocal } from '../core/dates';
import { dayType } from '../core/dayType';
import { canHaveHelp } from '../core/help';
import { DEFAULT_STEP, setupFor } from '../core/setup';
import type { ExerciseSetup, Setup } from '../core/setup';
import type { LocalDate, Muscle } from '../core/types';
import type { Machine } from '../data/machines';
import type { DoneIn, PastWorkout } from '../data/past';
import { usesMachines } from '../data/store';
import type { Store } from '../data/store';
import { amountText, inUnit } from './amounts';
import type { TodaySet } from './exercise';
import { loadOf, sidesIn } from './help';
import { listGyms } from './gyms';
import type { Gym } from './gyms';
import { DAY_NAMES } from './home';
import type { MapDay } from './home';
import { check } from './logging';
import type { Amounts } from './logging';
import { setsOn } from './machines';
import type { Of } from './machines';
import { dateText, machineNamer } from './names';
import { currentWorkout } from './openWorkout';
import { settings } from './settings';
import { dayText, minutesSince, readDone } from './workout';
import type { DoneExercise } from './workout';

/** Such as "Mon, Mar 2", with the year when it is not this one. */
export const longDate = (date: LocalDate, today: LocalDate): string => `${DAY_NAMES[daysBetween(mondayOf(date), date)]}, ${dateText(date, today)}`;

/** From the arrival at the gym, as while it goes on, or else from Start. Null when its times are made up. */
export const lengthOf = ({ imported, since, ended_at: end }: PastWorkout): number | null =>
  (imported ? null : minutesSince(since, end));

/** How many sets of each exercise, by workout. */
type SetCounts = Map<string, Map<string, number>>;

function countSets(doneIn: DoneIn[]): SetCounts {
  const counts: SetCounts = new Map();
  for (const { workoutId, exerciseId, sets } of doneIn) {
    const own = counts.get(workoutId) ?? new Map<string, number>();
    // On two machines it is still one exercise.
    counts.set(workoutId, own.set(exerciseId, (own.get(exerciseId) ?? 0) + sets));
  }
  return counts;
}

/**
 * Such as "Push day at Gym A". Without a type that was chosen, it is named after what was done when that is clear. This
 * is worked out each time, so that a correction of the sets also corrects the name.
 */
function placeText({ id, gym_id: gymId, focus: chosen, imported }: PastWorkout, gyms: Gym[], done: SetCounts, primaryOf: (exerciseId: string) => readonly Muscle[]): string {
  const focus = chosen ?? dayType([...done.get(id) ?? []].map(([exerciseId, sets]) => ({ id: exerciseId, primary: primaryOf(exerciseId), sets })));
  const day = dayText({ gymId, focus, gymName: gyms.find((gym) => gym.id === gymId)?.name ?? null });
  return imported && gymId === null ? `${day}, imported` : day;
}

export interface PastExercise extends DoneExercise { sets: TodaySet[]; setup: Setup }

export interface PastDay {
  title: string;
  /** In the order done. Empty when their last sets were deleted. */
  workouts: { id: string; place: string; minutes: number | null; exercises: PastExercise[] }[];
}

/** The workouts of a day, or only the one that was chosen. */
export async function readDay(
  store: Store, { date, workoutId }: { date: LocalDate; workoutId?: string }, now: number, timeZone: string,
): Promise<PastDay> {
  const today = toLocal(now, timeZone).date;
  const [workouts, gyms, all, machines, unit] = await Promise.all([
    // Travelling west can leave a workout dated after today, which counts as today.
    store.pastWorkouts(workoutId === undefined ? { from: date, to: date === today ? undefined : date } : { ids: [workoutId] }),
    listGyms(store), store.candidates(), store.machineNames(), settings(store).get('unit'),
  ]);
  const exercises = new Map(all.map((exercise) => [exercise.id, exercise]));
  const counts = countSets(await store.doneIn({ workoutIds: workouts.map(({ id }) => id) }));
  const primaryOf = (id: string) => exercises.get(id)?.primary ?? [];

  async function withSetup(done: DoneExercise, workoutId: string): Promise<PastExercise> {
    const [exercise, machine] = await Promise.all([
      store.get<ExerciseSetup>('exercises', done.exerciseId),
      done.machineId === null ? null : store.get<Machine>('machines', done.machineId),
    ]);
    const setup: Setup = exercise ? setupFor(exercise, machine, unit) : { unit, step: DEFAULT_STEP[unit], plates: false, emptyWeight: null };
    const history = canHaveHelp(done.exerciseId)
      ? await store.history({ exerciseId: done.exerciseId, machineId: done.machineId, beforeWorkoutId: workoutId }, setup.unit) : [];
    const sidesOf = sidesIn(done.exerciseId, history, done.sets, setup);
    return {
      ...done, setup,
      sets: done.sets.map((set) => ({
        ...set, text: amountText(set), sides: sidesOf(set.weight, set.unit),
        least: exercise ? setupFor(exercise, machine && { ...machine, unit: null }, set.unit).emptyWeight ?? 0 : 0,
      })),
    };
  }

  return {
    title: longDate(date, today),
    workouts: await Promise.all(workouts.reverse().map(async (workout) => {
      const done = await readDone(store, await store.setsOf(workout.id), { beforeWorkoutId: workout.id }, { exercises, machines });
      return {
        id: workout.id, place: placeText(workout, gyms, counts, primaryOf), minutes: lengthOf(workout), exercises: await Promise.all(done.map((one) => withSetup(one, workout.id))),
      };
    })),
  };
}

export interface PastRow {
  workoutId: string;
  date: LocalDate;
  title: string;
  /** With how long, when that is known. */
  place: string;
  /** The exercises, or the sets of the only one that is asked for. */
  what: string;
}

/** The newest workouts that are over, or those with an exercise, on one machine if it uses them. */
export async function readPast(
  store: Store, { limit, of }: { limit: number; of?: Of }, now: number, timeZone: string,
): Promise<{ title: string; rows: PastRow[]; hasMore: boolean }> {
  const today = toLocal(now, timeZone).date;
  const [gyms, exercises, machines, defaultUnit] = await Promise.all([
    listGyms(store), store.list<ExerciseSetup & { name: string; primary_muscles: string }>('exercises'), store.machineNames(), settings(store).get('unit'),
  ]);
  const known = new Map(exercises.map((one) => [one.id, one]));
  const primaryOf = (id: string): Muscle[] => JSON.parse(known.get(id)?.primary_muscles ?? '[]');
  const nameOf = machineNamer(machines);
  const titleOf = ({ exerciseId, machineId }: Of) => nameOf(known.get(exerciseId)?.name ?? 'Deleted exercise', machineId).title;
  const exercise = exercises.find(({ id }) => id === of?.exerciseId);
  const onMachine = usesMachines(exercise?.kind);

  // One more than asked for, to know whether there are more.
  const page = { limit: limit + 1 };
  const endOf = (id: string | null) => id && (machines.get(id)?.id ?? id);
  const found = await store.pastWorkouts(of ? {
    ...page,
    ids: (await store.doneIn({ exerciseId: of.exerciseId }))
      .filter(({ machineId }) => !onMachine || endOf(machineId) === of.machineId).map(({ workoutId }) => workoutId),
  } : page);
  const workouts = found.slice(0, limit);

  const doneIn = await store.doneIn({ workoutIds: workouts.map(({ id }) => id) });
  const counts = countSets(doneIn);
  const whats = new Map<string, string>();
  if (of) {
    const machine = of.machineId === null ? null : await store.get<Machine>('machines', of.machineId);
    const unit = exercise ? setupFor(exercise, machine, defaultUnit).unit : defaultUnit;
    const sets = setsOn(await store.setsIn({ workoutIds: workouts.map(({ id }) => id), exerciseId: of.exerciseId }), of, onMachine, machines);
    for (const { workout_id: id, weight, unit: from, reps, seconds } of sets) {
      // The line breaks between two sets, never inside one.
      const own = inUnit(weight ?? 0, from ?? unit, unit);
      const text = amountText({ weight: own, reps, seconds, load: loadOf(of.exerciseId, own, unit) }).replaceAll(' ', '\u00a0');
      whats.set(id, whats.has(id) ? `${whats.get(id)}, ${text}` : text);
    }
  } else {
    const titles = new Map<string, Set<string>>();
    for (const done of doneIn) {
      titles.set(done.workoutId, (titles.get(done.workoutId) ?? new Set()).add(titleOf(done)));
    }
    for (const [id, own] of titles) whats.set(id, [...own].join(', '));
  }

  return {
    title: of ? titleOf(of) : 'All workouts', hasMore: found.length > limit,
    rows: workouts.map((workout) => {
      const { id, date } = workout;
      const minutes = lengthOf(workout);
      return {
        workoutId: id, date, title: longDate(date, today),
        place: placeText(workout, gyms, counts, primaryOf) + (minutes === null ? '' : `, ${minutes} min`), what: whats.get(id) ?? '',
      };
    }),
  };
}

// These leave the workout as it is, so that it is not opened again or made longer. Records, last time and suggestions are
// worked out from the sets each time.

/** Nothing is changed when the set is gone. The weight is in the unit the set was logged in. */
export function editPastSet(
  store: Store, { workoutId, setId, weight, reps, seconds }: { workoutId: string; setId: string } & Amounts,
): Promise<'done' | 'gone'> {
  return store.transaction(async (inside) => {
    const set = await inside.get<{ workout_id: string; exercise_id: string }>('sets', setId);
    if (set?.workout_id !== workoutId) return 'gone';
    check({ weight, reps, seconds }, set.exercise_id);
    await inside.put('sets', { id: setId, weight, reps, seconds });
    return 'done';
  });
}

/** A workout without sets is left out everywhere, so its row can stay, and Undo only needs the set. */
export function deletePastSet(store: Store, setId: string): Promise<'done' | 'gone'> {
  return store.transaction(async (inside) => {
    if (!await inside.get('sets', setId)) return 'gone';
    await inside.remove('sets', setId);
    return 'done';
  });
}

/** Does nothing when the set has gone with the import it came from. */
export function undoPastDelete(store: Store, setId: string): Promise<void> {
  return store.transaction(async (inside) => {
    const deleted = await inside.listDeleted<{ id: string }>('sets');
    if (deleted.some(({ id }) => id === setId)) await inside.put('sets', { id: setId });
  });
}

/** How far from the middle of a day a touch still counts for it, so that it is as large as any button. */
const REACH = 24;

/** The closest day with a workout to a touch on the map, or null when none is near. */
export function dayAt(
  weeks: MapDay[][], { x, y }: { x: number; y: number }, { width, cell, gap }: { width: number; cell: number; gap: number },
): LocalDate | null {
  const column = (width + gap) / weeks.length;
  const near = weeks.flatMap((week, i) => week.flatMap(({ date, trained }, weekday) => {
    const away = Math.hypot(x - (i * column + (column - gap) / 2), y - (weekday * (cell + gap) + cell / 2));
    return trained && away < REACH ? [{ date, away }] : [];
  }));
  return near.sort((a, b) => a.away - b.away)[0]?.date ?? null;
}

/** What to open for a day with a workout: that day, or the workout in progress when it is the only one. */
export async function dayTarget(
  store: Store, date: LocalDate, now: number, timeZone: string,
): Promise<{ date: LocalDate } | { workoutId: string }> {
  const open = await currentWorkout(store, now);
  const to = date === toLocal(now, timeZone).date ? undefined : date;
  if (open && (await store.pastWorkouts({ from: date, to, limit: 1 })).length === 0) return { workoutId: open.id };
  return { date };
}
