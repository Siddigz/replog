// Logging the next set of an exercise, and changing or deleting one of today.
import type { Kind, LocalDate } from '../core/types';
import { usesMachines } from '../data/store';
import type { LogSet, Store } from '../data/store';
import { round } from './amounts';
import { chooseMachine, oldMachines, setsOn, UNNAMED } from './machines';
import type { OldMachine } from './machines';
import { MAX } from './numbers';
import { stillOpen } from './openWorkout';

export interface NextSet extends LogSet {
  /** The number that was on the button. When that set is already there, nothing is saved. */
  number: number;
}

/** `old` are machines that the set may have been on, to ask about. */
export type Logged = 'closed' | 'already' | { id: string; old: OldMachine[] };

interface Amounts { weight: number; reps: number | null; seconds: number | null }

function check({ weight, reps, seconds }: Amounts): void {
  const isCount = (value: number) => Number.isInteger(value) && value >= 1 && value <= MAX;
  const amount = reps ?? seconds;
  if (!(weight >= 0 && weight <= MAX) || (reps !== null && seconds !== null) || amount === null || !isCount(amount)) {
    throw new Error('Not a set');
  }
}

export function logNext(store: Store, { number, ...set }: NextSet, now: number): Promise<Logged> {
  return store.transaction(async (inside) => {
    check(set);
    const { workoutId, exerciseId } = set;
    const workout = await stillOpen(inside, workoutId, now);
    if (!workout) return 'closed';
    const exercise = await inside.get<{ kind: Kind }>('exercises', exerciseId);
    if (!exercise) throw new Error('This exercise was deleted');
    const { date } = (await inside.get<{ date: LocalDate }>('workouts', workoutId))!;
    const onMachine = usesMachines(exercise.kind);
    const names = await inside.machineNames();
    let { machineId } = onMachine
      ? await chooseMachine(inside, set, workout.gym_id, names) : { machineId: null };
    const sets = setsOn(await inside.setsOf(workoutId), { exerciseId, machineId }, onMachine, names);
    if (sets.length !== number - 1) return 'already';

    const old = onMachine && machineId === null && set.machineId !== UNNAMED ? await oldMachines(inside, exerciseId, set.unit, date) : [];
    if (set.machineId === UNNAMED && machineId === null) {
      // The one that takes sets without a machine can count as a named one by now, and this is another.
      const taken = await inside.unnamedAt(exerciseId, workout.gym_id);
      if (taken !== null) machineId = await inside.put('machines', { exercise_id: exerciseId });
    }
    return { id: await inside.logSet({ ...set, machineId }), old };
  });
}

interface SetOf { workoutId: string; setId: string }

/** Nothing is changed when the workout is over, or when the set is gone. */
export type Changed = 'done' | 'closed' | 'gone';

function change(store: Store, { workoutId, setId }: SetOf, now: number, work: (inside: Store) => Promise<unknown>): Promise<Changed> {
  return store.transaction(async (inside) => {
    if (!await stillOpen(inside, workoutId, now)) return 'closed';
    if (!await inside.get('sets', setId)) return 'gone';
    await work(inside);
    return 'done';
  });
}

/** The weight is in the unit the set was logged in, and as `setsOf` gives it. */
export function editSet(store: Store, { weight, reps, seconds, ...of }: SetOf & Amounts, now: number): Promise<Changed> {
  return change(store, of, now, async (inside) => {
    check({ weight, reps, seconds });
    const added = (await inside.setsOf(of.workoutId)).find(({ id }) => id === of.setId)?.added ?? 0;
    await inside.put('sets', { id: of.setId, weight: Math.max(0, round(weight - added, 2)), reps, seconds });
  });
}

export const deleteSet = (store: Store, of: SetOf, now: number): Promise<Changed> =>
  change(store, of, now, (inside) => inside.remove('sets', of.setId));

export function undoDelete(store: Store, { workoutId, setId }: SetOf, now: number): Promise<Changed> {
  return store.transaction(async (inside) => {
    if (!await stillOpen(inside, workoutId, now)) return 'closed';
    await inside.put('sets', { id: setId });
    return 'done';
  });
}
