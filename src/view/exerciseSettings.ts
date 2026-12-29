// The settings of an exercise and of a machine, and adding an exercise.
import { STEPS, setupFor } from '../core/setup';
import type { ExerciseSetup } from '../core/setup';
import type { Kind, Measure, Muscle, Unit } from '../core/types';
import { convert } from '../core/units';
import type { Machine } from '../data/machines';
import { usesMachines } from '../data/store';
import type { LoggedSet, Store } from '../data/store';
import { round } from './amounts';
import { UNNAMED, chooseMachine, setsOn } from './machines';
import { formatNumber } from './numbers';
import { USUAL_REST } from './rest';
import { settings } from './settings';

export interface Reps { min: number; max: number }

/** `machineId` is null for an exercise without machines, or when its machine is not added yet. It can be UNNAMED. */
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
  /** With no plates on. 0 when it was not entered. */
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

/** What was added to earlier sets, for a message and to undo it. */
export interface AddedWeight {
  exerciseId: string;
  machineId: string | null;
  weight: number;
  unit: Unit;
  sets: { id: string; before: number; after: number }[];
}

export interface Saved {
  /** The one the settings are on. Null for an exercise without machines, or when it is not added yet. */
  machineId: string | null;
  added: AddedWeight | null;
}

interface ExerciseRow extends ExerciseSetup {
  name: string; measure: Measure; note: string | null; rest_seconds: number; rep_min: number; rep_max: number;
}

interface Current {
  exercise: ExerciseRow;
  machine: Machine | null;
  view: ExerciseSettings;
  /** The earlier sets that had plates on, or could have had. */
  loaded: LoggedSet[];
}

async function readCurrent(store: Store, { exerciseId, machineId: given, gymId }: SettingsOf): Promise<Current> {
  const machineId = given === UNNAMED ? null : given;
  const exercise = await store.get<ExerciseRow>('exercises', exerciseId);
  if (!exercise) throw new Error('This exercise was deleted');
  const onMachine = usesMachines(exercise.kind);
  const names = await store.machineNames();
  const endOf = (id: string) => names.get(id)?.id ?? id;
  const machine = onMachine && machineId !== null ? await store.get<Machine>('machines', endOf(machineId)) : null;
  if (onMachine && machineId !== null && !machine) throw new Error('This machine was deleted');

  const app = settings(store);
  const [gym, unit, usualRest, sets] = await Promise.all([
    gymId === null ? null : store.get<{ name: string }>('gyms', gymId), app.get('unit'), app.get('restSeconds'), store.everySetOf(exerciseId),
  ]);
  // Holds do not go by weight. With only the body there was nothing to put plates on.
  const loaded = setsOn(sets, { exerciseId, machineId: machine?.id ?? null }, onMachine, names)
    .filter(({ weight, reps }) => reps !== null && weight !== null && (weight > 0 || exercise.kind !== 'bodyweight'));
  // It is read as if plates were shown, to know the empty weight before they are.
  const setup = setupFor({ ...exercise, plates: 1 }, machine && { ...machine, plates: 1 }, unit);
  const { kind, measure, rest_seconds: rest } = exercise;
  return {
    exercise, machine, loaded,
    view: {
      exerciseName: exercise.name, gymName: gym?.name ?? null, onMachine, name: machine?.name ?? null, note: machine?.note ?? exercise.note ?? '', measure,
      rest: rest === USUAL_REST ? usualRest : rest, usualRest, reps: { min: exercise.rep_min, max: exercise.rep_max },
      unit: setup.unit, step: setup.step, plates: (machine?.plates ?? exercise.plates) === 1, emptyWeight: setup.emptyWeight ?? 0,
      // A barbell always had one, which its plates were counted with.
      asksEarlier: loaded.length > 0 && kind !== 'barbell' && !(machine?.empty_weight || exercise.bar_weight),
      kind, canChangeKind: sets.length === 0,
    },
  };
}

export async function readExerciseSettings(store: Store, of: SettingsOf): Promise<ExerciseSettings> {
  return (await readCurrent(store, of)).view;
}

/** The machine that the first set would make, or the one it would go to. */
async function makeMachine(store: Store, { exerciseId, machineId, gymId }: SettingsOf): Promise<string> {
  const names = await store.machineNames();
  if (machineId !== UNNAMED && (await chooseMachine(store, { exerciseId, machineId: null }, gymId, names)).mustPick) {
    throw new Error('Choose first which machine this is');
  }
  const taken = await store.unnamedAt(exerciseId, gymId);
  // One that was picked as another machine is, and so is one in place of a machine that counts as a named one by now.
  const isOther = taken === null ? machineId === UNNAMED : names.get(taken)?.id !== taken;
  const id = isOther ? await store.put('machines', { exercise_id: exerciseId }) : await store.unnamedMachine(exerciseId, gymId);
  if (gymId !== null) {
    await store.put('machine_gyms', { machine_id: id, gym_id: gymId });
    await store.put('exercise_gyms', { exercise_id: exerciseId, gym_id: gymId, available: 1 });
  }
  return id;
}

/** Saves the changes given, all of them or none. A setting of a machine that is not added yet adds it. */
export function saveExerciseSettings(store: Store, of: SettingsOf, changes: ExerciseChanges): Promise<Saved> {
  return store.transaction(async (inside) => {
    const { rest, reps, kind, earlierIncluded, ...own } = changes;
    let { exercise, machine, view, loaded } = await readCurrent(inside, of);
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
    if (Object.values(own).every((value) => value === undefined)) return { machineId: machine?.id ?? null, added: null };

    const { name, unit = view.unit, note, step, plates, emptyWeight } = own;
    const shared = {
      ...(note !== undefined && { note: note.trim() }),
      ...(step !== undefined && { step, step_unit: unit }),
      ...(plates !== undefined && { plates: plates ? 1 : 0 }),
    };
    if (!view.onMachine) {
      if (name !== undefined || own.unit) throw new Error('Only a machine has its own name and unit');
      await inside.put('exercises', {
        id: exerciseId, ...shared, ...(emptyWeight !== undefined && { bar_weight: emptyWeight || null, bar_unit: emptyWeight ? unit : null }),
      });
    } else {
      if (name !== undefined && !name.trim()) throw new Error('A machine needs a name');
      const id = machine?.id ?? await makeMachine(inside, of);
      machine = (await inside.get<Machine>('machines', id))!;
      await inside.put('machines', {
        id, ...shared, ...(name !== undefined && { name: name.trim() }), ...(own.unit && { unit }),
        ...(emptyWeight !== undefined && { empty_weight: emptyWeight || null, empty_unit: emptyWeight ? unit : null }),
      });
    }
    const machineId = machine?.id ?? null;
    if (!emptyWeight || !view.asksEarlier || earlierIncluded !== false) return { machineId, added: null };
    const sets = loaded.map(({ id, weight, unit: from }) => (
      { id, before: weight!, after: round(weight! + convert(emptyWeight, unit, from ?? unit), 2) }));
    for (const { id, after } of sets) await inside.put('sets', { id, weight: after });
    return { machineId, added: { exerciseId, machineId, weight: emptyWeight, unit, sets } };
  });
}

/** Such as "Added 50 lb to 12 older sets". */
export const addedText = ({ weight, unit, sets }: AddedWeight): string =>
  `Added ${formatNumber(weight)} ${unit} to ${sets.length} older ${sets.length === 1 ? 'set' : 'sets'}`;

/** Takes it off the sets that still have the weight it gave them. The weight with no plates on is then not entered. */
export function undoEmptyWeight(store: Store, { exerciseId, machineId, weight, sets }: AddedWeight): Promise<void> {
  return store.transaction(async (inside) => {
    for (const { id, before, after } of sets) {
      if ((await inside.get<{ weight: number | null }>('sets', id))?.weight === after) await inside.put('sets', { id, weight: before });
    }
    if (machineId === null) {
      await inside.put('exercises', { id: exerciseId, bar_weight: null, bar_unit: null });
      return;
    }
    // It can have been attached to an old one since, which then got the weight as well.
    const end = (await inside.machineNames()).get(machineId)?.id ?? machineId;
    for (const id of new Set([machineId, end])) {
      const machine = await inside.get<Machine>('machines', id);
      if (!machine) throw new Error('This machine was deleted');
      if (id === machineId || machine.empty_weight === weight) await inside.put('machines', { id, empty_weight: null, empty_unit: null });
    }
  });
}

async function changeKind(store: Store, { exerciseId, gymId }: SettingsOf, kind: Kind, view: ExerciseSettings): Promise<void> {
  if (!view.canChangeKind) throw new Error('An exercise with sets keeps its kind');
  const isBar = kind === 'barbell';
  await store.put('exercises', {
    id: exerciseId, kind, everywhere: usesMachines(kind) ? 0 : 1,
    ...(isBar !== (view.kind === 'barbell') && { plates: isBar ? 1 : 0 }), bar_weight: null, bar_unit: null,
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

export function nextStep(step: number, way: 1 | -1, unit: Unit): number {
  const steps = STEPS[unit];
  return (way === 1 ? steps.find((one) => one > step) : steps.findLast((one) => one < step)) ?? step;
}
