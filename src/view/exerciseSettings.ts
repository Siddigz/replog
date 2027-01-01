// The settings of an exercise and of a machine, and adding an exercise.
import { HOME, gymName, isHome } from '../core/home';
import { canHaveHelp } from '../core/help';
import { repLogName } from '../core/names';
import { STEPS, canSetBar, setupFor } from '../core/setup';
import type { ExerciseSetup } from '../core/setup';
import type { Kind, Measure, Muscle, Unit } from '../core/types';
import type { Machine } from '../data/machines';
import { usesMachines } from '../data/store';
import type { LoggedSet, Store } from '../data/store';
import { addToSets, loadedSets } from './emptyWeight';
import type { AddedWeight } from './emptyWeight';
import { UNNAMED, allSetsOn, machineToSet, setsOn } from './machines';
import { cleanName, plain } from './names';
import { ownRest, setOwnRest } from './rest';
import { settings } from './settings';

export interface Reps { min: number; max: number }

/**
 * `machineId` is null for an exercise without machines, or when there is none here: then `machineToSet` says what it is about. It
 * can be UNNAMED.
 */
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
  /** For an EZ bar, whose weight `emptyWeight` then is. */
  canSetBar: boolean;
  /** Entering that weight needs an answer first: whether it was part of the weights logged so far. */
  asksEarlier: boolean;
  kind: Kind;
  canChangeKind: boolean;
  /** Added by the owner, who can change its muscles and delete it. One of the library can only be renamed. */
  own: boolean;
  muscles: Muscle[];
  /** How many there are, on any machine and on this one. */
  sets: number;
  machineSets: number;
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

export interface Saved {
  /**
   * The one to go on with. Null for an exercise without machines, when it is not added yet, and for an imported one that nobody
   * said is here: a setting does not say that, so the first set is still asked about.
   */
  machineId: string | null;
  added: AddedWeight | null;
}

interface ExerciseRow extends ExerciseSetup {
  name: string; measure: Measure; note: string | null; rep_min: number; rep_max: number;
  custom: number; primary_muscles: string;
}

interface Current {
  exercise: ExerciseRow;
  machine: Machine | null;
  view: ExerciseSettings;
  /** The earlier sets that had plates on, or could have had. */
  loaded: LoggedSet[];
}

async function readCurrent(store: Store, { exerciseId, machineId: given, gymId }: SettingsOf): Promise<Current> {
  const exercise = await store.get<ExerciseRow>('exercises', exerciseId);
  if (!exercise) throw new Error('This exercise was deleted');
  const onMachine = usesMachines(exercise.kind);
  const names = await store.machineNames();
  const machineId = given === UNNAMED || !onMachine ? null : given ?? (await machineToSet(store, exerciseId, gymId, names)).machineId;
  const endOf = (id: string) => names.get(id)?.id ?? id;
  const machine = onMachine && machineId !== null ? await store.get<Machine>('machines', endOf(machineId)) : null;
  if (onMachine && machineId !== null && !machine) throw new Error('This machine was deleted');

  const app = settings(store);
  const [gym, unit, usualRest, sets] = await Promise.all([
    gymId === null ? null : store.get<{ id: string; name: string }>('gyms', gymId), app.get('unit'), app.get('restSeconds'), store.everySetOf(exerciseId),
  ]);
  const loaded = await loadedSets(store, sets, { exerciseId, machineId: machine?.id ?? null, kind: exercise.kind }, onMachine, names);
  // It is read as if plates were shown, to know the empty weight before they are.
  const setup = setupFor({ ...exercise, plates: 1 }, machine && { ...machine, plates: 1 }, unit);
  const { kind, measure } = exercise;
  return {
    exercise, machine, loaded,
    view: {
      exerciseName: exercise.name, gymName: gym && gymName(gym), onMachine, name: (machine && names.get(machine.id)?.name) ?? null, note: machine?.note ?? exercise.note ?? '', measure,
      rest: await ownRest(store, exerciseId) ?? usualRest, usualRest, reps: { min: exercise.rep_min, max: exercise.rep_max },
      unit: setup.unit, step: setup.step, plates: (machine?.plates ?? exercise.plates) === 1, emptyWeight: setup.emptyWeight ?? 0,
      canSetBar: canSetBar(exercise),
      // A barbell always had one, which its plates were counted with.
      asksEarlier: loaded.length > 0 && kind !== 'barbell' && !(machine?.empty_weight || exercise.bar_weight),
      kind, canChangeKind: sets.length === 0 && !canHaveHelp(exerciseId), own: exercise.custom === 1, muscles: JSON.parse(exercise.primary_muscles) as Muscle[],
      sets: sets.length, machineSets: machine ? setsOn(sets, { exerciseId, machineId: machine.id }, onMachine, names).length : 0,
    },
  };
}

export async function readExerciseSettings(store: Store, of: SettingsOf): Promise<ExerciseSettings> {
  return (await readCurrent(store, of)).view;
}

/** The machine that the first set would make, or the one it would go to. */
export async function makeMachine(store: Store, { exerciseId, machineId, gymId }: SettingsOf): Promise<string> {
  const names = await store.machineNames();
  if (machineId !== UNNAMED && (await machineToSet(store, exerciseId, gymId, names)).mustPick) {
    throw new Error('Choose first which machine this is');
  }
  const taken = await store.unnamedAt(exerciseId, gymId);
  // One that was picked as another machine is a new one, and so is one in place of a machine that counts as a named one by now.
  const isOther = machineId === UNNAMED || (taken !== null && names.get(taken)?.id !== taken);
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
    const isImplied = of.machineId === null && machine !== null;
    if (kind !== undefined && kind !== view.kind) await changeKind(inside, of, kind, view);
    // Set to what the app has, it follows that.
    if (rest !== undefined) await setOwnRest(inside, exerciseId, rest === view.usualRest ? null : rest);
    if (reps) await inside.put('exercises', { id: exerciseId, rep_min: reps.min, rep_max: reps.max });
    if (Object.values(own).every((value) => value === undefined)) {
      return { machineId: isImplied ? null : machine?.id ?? null, added: null };
    }

    const { name, unit = view.unit, note, step, plates, emptyWeight } = own;
    if (emptyWeight !== undefined && view.kind === 'barbell') {
      if (!view.canSetBar) throw new Error('A barbell keeps the weight of its bar');
      if (emptyWeight === 0) throw new Error('A bar weighs something');
    }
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
    const goesOn = isImplied ? null : machineId;
    if (!emptyWeight || !view.asksEarlier || earlierIncluded !== false) return { machineId: goesOn, added: null };
    const known = (await allSetsOn(inside, { exerciseId, machineId }, view.onMachine, await inside.machineNames())).map(({ id }) => id);
    const sets = await addToSets(inside, loaded, emptyWeight, unit);
    return { machineId: goesOn, added: { exerciseId, machineId, weight: emptyWeight, unit, sets, known } };
  });
}

async function changeKind(store: Store, { exerciseId, gymId }: SettingsOf, kind: Kind, view: ExerciseSettings): Promise<void> {
  if (canHaveHelp(exerciseId)) throw new Error('This exercise keeps its kind');
  if (!view.canChangeKind) throw new Error('An exercise with sets keeps its kind');
  const isBar = kind === 'barbell';
  await store.put('exercises', {
    id: exerciseId, kind, everywhere: usesMachines(kind) ? 0 : 1,
    ...(isBar !== (view.kind === 'barbell') && { plates: isBar ? 1 : 0 }), bar_weight: null, bar_unit: null,
  });
  if (gymId !== null) await store.put('exercise_gyms', { exercise_id: exerciseId, gym_id: gymId, available: 1 });
}

/** Adds one, on the list of this gym. One with the same name and kind that is already there is given instead, and at Home goes on its list. */
export function addExercise(
  store: Store, { name, kind, muscles }: { name: string; kind: Kind; muscles: Muscle[] }, gymId: string | null,
): Promise<string> {
  return store.transaction(async (inside) => {
    const wanted = cleanName(name);
    if (!wanted) throw new Error('An exercise needs a name');
    if (muscles.length === 0) throw new Error('An exercise needs a main muscle');
    const alike = (await inside.list<{ id: string; name: string; kind: Kind }>('exercises')).filter((one) => one.kind === kind);
    // One that was renamed is still the one RepLog calls that, unless another has the name now.
    const same = alike.find(({ name: other }) => plain(other) === plain(wanted)) ?? alike.find(({ id }) => plain(repLogName(id) ?? '') === plain(wanted));
    const id = same?.id ?? await inside.put('exercises', {
      name: wanted, kind, primary_muscles: JSON.stringify(muscles), custom: 1, everywhere: usesMachines(kind) ? 0 : 1,
    });
    if (isHome(gymId)) await inside.addAt(id, HOME.id);
    else if (gymId !== null && !same && usesMachines(kind)) await inside.put('exercise_gyms', { exercise_id: id, gym_id: gymId, available: 1 });
    return id;
  });
}

const REST_STEP = 15;

export const nextRest = (rest: number, way: 1 | -1): number => Math.min(600, Math.max(REST_STEP, rest + way * REST_STEP));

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
