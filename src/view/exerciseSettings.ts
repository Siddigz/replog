// The settings of an exercise and of a machine, and adding an exercise.
import { setupFor } from '../core/setup';
import type { ExerciseSetup } from '../core/setup';
import type { Kind, Measure, Muscle, Unit } from '../core/types';
import { emptyFromId } from '../data/emptyWeight';
import type { Machine } from '../data/machines';
import { usesMachines } from '../data/store';
import type { Store } from '../data/store';
import { USUAL_REST } from './rest';
import { settings } from './settings';

export interface Reps { min: number; max: number }

/** `machineId` is null for an exercise without machines, or when its machine is not added yet. */
export interface SettingsOf { exerciseId: string; machineId: string | null; gymId: string | null }

export interface ExerciseSettings {
  exerciseName: string;
  gymName: string | null;
  onMachine: boolean;
  /** On the machine. Null when it has none yet, or for an exercise without machines. */
  name: string | null;
  note: string;
  measure: Measure;
  rest: number;
  /** The rest that the settings of the app have. */
  usualRest: number;
  reps: Reps;
  unit: Unit;
  step: number;
  plates: boolean;
  /** With no plates on. */
  emptyWeight: number;
  /** Entering that weight needs an answer first: whether it was part of the weights logged so far. */
  asksEarlier: boolean;
  kind: Kind;
  canChangeKind: boolean;
}

/** Those down to the empty weight are saved on the machine, if there is one. The unit and the name only exist there. */
export interface ExerciseChanges {
  name?: string;
  unit?: Unit;
  note?: string;
  step?: number;
  plates?: boolean;
  emptyWeight?: number;
  /** The answer to `asksEarlier`. */
  earlierIncluded?: boolean;
  rest?: number;
  reps?: Reps;
  kind?: Kind;
}

interface ExerciseRow extends ExerciseSetup {
  name: string; measure: Measure; note: string | null; rest_seconds: number; rep_min: number; rep_max: number;
}

interface Current { exercise: ExerciseRow; machine: Machine | null; view: ExerciseSettings }

async function readCurrent(store: Store, { exerciseId, machineId, gymId }: SettingsOf): Promise<Current> {
  const exercise = await store.get<ExerciseRow>('exercises', exerciseId);
  if (!exercise) throw new Error('This exercise was deleted');
  const onMachine = usesMachines(exercise.kind);
  const names = await store.machineNames();
  const endOf = (id: string) => names.get(id)?.id ?? id;
  const machine = onMachine && machineId !== null ? await store.get<Machine>('machines', endOf(machineId)) : null;
  if (onMachine && machineId !== null && !machine) throw new Error('This machine was deleted');

  const app = settings(store);
  const [gym, unit, usualRest, done] = await Promise.all([
    gymId === null ? null : store.get<{ name: string }>('gyms', gymId), app.get('unit'), app.get('restSeconds'), store.lastDone(),
  ]);
  const own = done.filter((one) => one.exerciseId === exerciseId);
  const used = machine ? own.filter((one) => one.machineId !== null && endOf(one.machineId) === machine.id) : onMachine ? [] : own;
  // It is read as if plates were shown, to know the empty weight before they are.
  const setup = setupFor({ ...exercise, plates: 1 }, machine && { ...machine, plates: 1 }, unit);
  const { kind, measure, rest_seconds: rest } = exercise;
  return {
    exercise, machine,
    view: {
      exerciseName: exercise.name, gymName: gym?.name ?? null, onMachine, name: machine?.name ?? null, note: machine?.note ?? exercise.note ?? '', measure,
      rest: rest === USUAL_REST ? usualRest : rest, usualRest, reps: { min: exercise.rep_min, max: exercise.rep_max },
      unit: setup.unit, step: setup.step, plates: (machine?.plates ?? exercise.plates) === 1, emptyWeight: setup.emptyWeight ?? 0,
      // A barbell always had one, which its plates were counted with.
      asksEarlier: used.length > 0 && kind !== 'barbell' && (machine?.empty_weight ?? exercise.bar_weight) === null,
      kind, canChangeKind: own.length === 0,
    },
  };
}

export async function readExerciseSettings(store: Store, of: SettingsOf): Promise<ExerciseSettings> {
  return (await readCurrent(store, of)).view;
}

/** The machine that the first set would make, or the one it would go to. */
async function makeMachine(store: Store, { exerciseId, gymId }: SettingsOf): Promise<string> {
  const taken = await store.unnamedAt(exerciseId, gymId);
  // One that counts as a named one by now is another machine.
  const isFree = taken !== null && (await store.machineNames()).get(taken)?.id === taken;
  const id = isFree ? taken : await store.put('machines', { exercise_id: exerciseId });
  if (gymId !== null) {
    await store.put('machine_gyms', { machine_id: id, gym_id: gymId });
    await store.put('exercise_gyms', { exercise_id: exerciseId, gym_id: gymId, available: 1 });
  }
  return id;
}

/**
 * Saves the changes given, all of them or none. A setting of a machine that is not added yet adds it. Gives the machine
 * they are on, null without one.
 */
export function saveExerciseSettings(store: Store, of: SettingsOf, changes: ExerciseChanges, now: number): Promise<string | null> {
  return store.transaction(async (inside) => {
    const { rest, reps, kind, earlierIncluded, ...own } = changes;
    let { exercise, machine, view } = await readCurrent(inside, of);
    const { exerciseId } = of;
    if (kind !== undefined && kind !== view.kind) await changeKind(inside, of, kind, view);
    if (rest !== undefined || reps) {
      await inside.put('exercises', {
        id: exerciseId,
        // Set to what the app has, it follows that.
        ...(rest !== undefined && { rest_seconds: rest === view.usualRest ? USUAL_REST : rest }),
        ...(reps && { rep_min: reps.min, rep_max: reps.max }),
      });
    }
    if (Object.values(own).every((value) => value === undefined)) return machine?.id ?? null;

    const { name, unit = view.unit, note, step, plates, emptyWeight } = own;
    const shared = {
      ...(note !== undefined && { note: note.trim() }),
      ...(step !== undefined && { step, step_unit: unit }),
      ...(plates !== undefined && { plates: plates ? 1 : 0 }),
    };
    if (!view.onMachine) {
      if (name !== undefined || own.unit) throw new Error('Only a machine has its own name and unit');
      await inside.put('exercises', {
        id: exerciseId, ...shared, ...(emptyWeight !== undefined && { bar_weight: emptyWeight || null, bar_unit: unit }),
      });
    } else {
      if (name !== undefined && !name.trim()) throw new Error('A machine needs a name');
      const id = machine?.id ?? await makeMachine(inside, of);
      machine = (await inside.get<Machine>('machines', id))!;
      await inside.put('machines', {
        id, ...shared, ...(name !== undefined && { name: name.trim() }), ...(own.unit && { unit }),
        ...(emptyWeight !== undefined && { empty_weight: emptyWeight, empty_unit: unit }),
      });
    }
    if (emptyWeight !== undefined && view.asksEarlier && earlierIncluded === false) {
      const names = await inside.machineNames();
      // Each machine keeps its own, so that it stays right when they are merged or taken apart later.
      const ids = machine ? [...names].filter(([, one]) => one.id === machine!.id).map(([id]) => id) : [exerciseId];
      for (const id of ids) await inside.put('settings', { id: emptyFromId(id), value: JSON.stringify(now) });
    }
    return machine?.id ?? null;
  });
}

async function changeKind(store: Store, { exerciseId, gymId }: SettingsOf, kind: Kind, view: ExerciseSettings): Promise<void> {
  if (!view.canChangeKind) throw new Error('An exercise with sets keeps its kind');
  const isBar = kind === 'barbell';
  await store.put('exercises', {
    id: exerciseId, kind, everywhere: usesMachines(kind) ? 0 : 1,
    ...(isBar !== (view.kind === 'barbell') && { plates: isBar ? 1 : 0, bar_weight: null, bar_unit: null }),
  });
  if (gymId !== null) await store.put('exercise_gyms', { exercise_id: exerciseId, gym_id: gymId, available: 1 });
}

/** Adds one, on the list of this gym. One with the same name and kind that is already there is given instead. */
export function addExercise(
  store: Store, { name, kind, muscles }: { name: string; kind: Kind; muscles: Muscle[] }, gymId: string | null,
): Promise<string> {
  return store.transaction(async (inside) => {
    const wanted = name.trim();
    if (!wanted) throw new Error('An exercise needs a name');
    if (muscles.length === 0) throw new Error('An exercise needs a main muscle');
    const same = (await inside.list<{ id: string; name: string; kind: Kind }>('exercises'))
      .find((one) => one.kind === kind && one.name.toLowerCase() === wanted.toLowerCase());
    if (same) return same.id;
    const id = await inside.put('exercises', {
      name: wanted, kind, primary_muscles: JSON.stringify(muscles), custom: 1, everywhere: usesMachines(kind) ? 0 : 1,
    });
    if (gymId !== null && usesMachines(kind)) {
      await inside.put('exercise_gyms', { exercise_id: id, gym_id: gymId, available: 1 });
    }
    return id;
  });
}

const REST_STEP = 15;

/** The next rest to choose. 90 s stands for the rest of the app, so it is passed over when that is another. */
export function nextRest(rest: number, way: 1 | -1, usual: number): number {
  let next = rest + way * REST_STEP;
  if (next === USUAL_REST && usual !== USUAL_REST) next += way * REST_STEP;
  return Math.min(600, Math.max(REST_STEP, next));
}

const REPS: readonly Reps[] = [[1, 3], [3, 5], [4, 6], [5, 8], [6, 10], [8, 12], [10, 15], [12, 20], [15, 25], [20, 30]]
  .map(([min, max]) => ({ min, max }));

export function nextReps(reps: Reps, way: 1 | -1): Reps {
  const compare = (other: Reps) => way * (other.min - reps.min || other.max - reps.max);
  return (way === 1 ? REPS.find((other) => compare(other) > 0) : REPS.findLast((other) => compare(other) > 0)) ?? reps;
}

const STEPS: Record<Unit, readonly number[]> = {
  lb: [1, 2, 2.5, 3, 4, 5, 6, 7, 7.5, 8, 9, 10, 12.5, 15, 20, 25, 30, 35, 40, 45, 50],
  kg: [0.5, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 7.5, 8, 9, 10, 12.5, 15, 20, 25],
};

export function nextStep(step: number, way: 1 | -1, unit: Unit): number {
  const steps = STEPS[unit];
  return (way === 1 ? steps.find((one) => one > step) : steps.findLast((one) => one < step)) ?? step;
}
