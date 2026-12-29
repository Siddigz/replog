// One exercise of the workout in progress: last time, today, and what to do in the next set.
import { toLocal } from '../core/dates';
import { DEFAULT_PLATES, platesPerSide } from '../core/plates';
import { repBests } from '../core/records';
import { setupFor } from '../core/setup';
import type { ExerciseSetup, Setup } from '../core/setup';
import { comebackTarget, nextAfterGuess, nextPlanned, suggestHold, suggestSets } from '../core/suggest';
import type { PastSession, PastSet, PlannedSet, Reason, Training } from '../core/suggest';
import type { LocalDate, Measure, Muscle, Unit } from '../core/types';
import { convert } from '../core/units';
import type { Machine } from '../data/machines';
import { usesMachines } from '../data/store';
import type { LogSet, LoggedSet, MachineChoice, MachineName, Store } from '../data/store';
import { capital, dateText, listText, machineNamer } from './names';
import type { Title } from './names';
import { formatNumber, MAX } from './numbers';
import { stillOpen } from './openWorkout';
import { withRecords } from './records';
import type { DoneSet } from './records';
import { settings } from './settings';

/** Given as a machine: the one here without a name, which the first set logged on it makes. */
export const UNNAMED = 'unnamed';

export interface TodaySet extends DoneSet { text: string }

/** One line for each set, with what was done last time beside today. */
export interface SetRow {
  last: string | null;
  today: TodaySet | null;
  /** What to do better than last time, for the next set. */
  hint: string | null;
}

export type Bests =
  /** `own` is false for a weight that was done for more reps. */
  | { kind: 'weight'; rows: { reps: number; weight: number; date: string; own: boolean }[] }
  | { kind: 'reps' | 'seconds'; rows: { amount: number; date: string }[] };

export interface MachineOption { id: string; name: string; detail: string | null }

/** The last set of the workout, of any exercise, and how long to rest after it. */
export interface Rest { setId: string; at: number; seconds: number }

export interface SameQuestion { machineId: string; name: string; gym: string; last: string[] }

/** A machine from FitNotes that is in no gym yet. */
export interface OldMachine { id: string; name: string; last: string[] }

export interface ExerciseView extends Title {
  gymId: string | null;
  measure: Measure;
  /** The usual set has no weight, so the box starts at 0. */
  noWeight: boolean;
  /** Null when the exercise uses none, or when the first set makes it. */
  machineId: string | null;
  machines: MachineOption[];
  canPick: boolean;
  /** There are several here and none was used yet. */
  mustPick: boolean;
  /** To ask before anything else, for a machine that is at another gym only. */
  same: SameQuestion | null;
  muscles: { primary: Muscle[]; secondary: Muscle[] };
  note: string | null;
  setup: Setup;
  rows: SetRow[];
  today: TodaySet[];
  /** The number of the next set. */
  next: number;
  suggestion: PlannedSet | { seconds: number } | null;
  reason: string | null;
  bests: Bests;
  rest: Rest | null;
}

interface ExerciseRow extends ExerciseSetup {
  name: string; measure: Measure; primary_muscles: string; secondary_muscles: string;
  rep_min: number; rep_max: number; rest_seconds: number; note: string | null;
}

interface Of { exerciseId: string; machineId: string | null }

const round = (value: number, digits: number): number => Math.round(value * 10 ** digits) / 10 ** digits;

/** In the unit on screen. A converted weight with all its decimals would say more than was measured. */
const inUnit = (weight: number, from: Unit, to: Unit): number => (from === to ? weight : round(convert(weight, from, to), 1));

function amountText({ weight, reps, seconds }: { weight: number; reps: number | null; seconds: number | null }): string {
  if (seconds !== null) return `${seconds} s`;
  return weight > 0 ? `${formatNumber(weight)} × ${reps}` : `${reps} ${reps === 1 ? 'rep' : 'reps'}`;
}

/** Which machine to go on with, given the one that was opened or picked. */
async function chooseMachine(
  store: Store, { exerciseId, machineId: wanted }: Of, gymId: string | null, names: Map<string, MachineName>,
): Promise<{ machineId: string | null; mustPick: boolean }> {
  const named = wanted === null ? undefined : names.get(wanted);
  if (named && !named.deleted) return { machineId: named.id, mustPick: false };
  if (wanted === UNNAMED) {
    const here = await store.machinesAt(exerciseId, gymId);
    return { machineId: here.find(({ name }) => name === null)?.id ?? null, mustPick: false };
  }
  if (gymId === null) {
    const id = await store.unnamedAt(exerciseId, null);
    return { machineId: id && names.get(id)!.id, mustPick: false };
  }
  const usual = await store.usualMachine(exerciseId, gymId);
  return { machineId: usual?.id ?? null, mustPick: !usual && (await store.machinesAt(exerciseId, gymId)).length > 1 };
}

/** The sets of a workout that belong to an exercise, or to one of its machines. */
function setsOn(sets: LoggedSet[], { exerciseId, machineId }: Of, onMachine: boolean, names: Map<string, MachineName>): LoggedSet[] {
  const endOf = (id: string | null) => id && (names.get(id)?.id ?? id);
  return sets.filter((set) => set.exercise_id === exerciseId
    && (!onMachine || (machineId !== null && endOf(set.machine_id) === machineId)));
}

/** Null when the workout has ended or was removed. */
export async function readExercise(
  store: Store, { exerciseId, machineId: wanted, workoutId }: Of & { workoutId: string }, now: number, timeZone: string,
): Promise<ExerciseView | null> {
  const [workout, exercise] = await Promise.all([
    store.get<{ gym_id: string | null; date: LocalDate; ended_at: number | null }>('workouts', workoutId),
    store.get<ExerciseRow>('exercises', exerciseId),
  ]);
  if (!workout || workout.ended_at !== null) return null;
  if (!exercise) throw new Error('This exercise was deleted');

  const { gym_id: gymId } = workout;
  const onMachine = usesMachines(exercise.kind);
  const [sets, names, defaultUnit] = await Promise.all([
    store.setsOf(workoutId), store.machineNames(), settings(store).get('unit'),
  ]);
  const { machineId, mustPick } = onMachine
    ? await chooseMachine(store, { exerciseId, machineId: wanted }, gymId, names) : { machineId: null, mustPick: false };
  const [machine, options, rest] = await Promise.all([
    machineId === null ? null : store.get<Machine>('machines', machineId),
    onMachine ? readMachines(store, exerciseId, gymId) : null,
    readRest(store, sets),
  ]);

  const of = { exerciseId, machineId, exceptWorkoutId: workoutId };
  const setup = setupFor(exercise, machine, defaultUnit);
  const { unit } = setup;
  const own = setsOn(sets, of, onMachine, names);
  // A new machine has no history yet, but it can start from another one.
  const history = onMachine && machineId === null ? [] : await store.history(of, unit);
  const holds = exercise.measure === 'time' || own.some(({ seconds }) => seconds !== null) ? await store.holds(of) : [];
  const today: TodaySet[] = withRecords(own, history, holds, unit)
    .map((set) => ({ ...set, text: amountText({ ...set, weight: inUnit(set.weight, set.unit, unit) }) }));

  const muscles = {
    primary: JSON.parse(exercise.primary_muscles) as Muscle[], secondary: JSON.parse(exercise.secondary_muscles) as Muscle[],
  };
  const training: Training = {
    exerciseDates: await store.exerciseDates(exerciseId, workoutId),
    muscleDates: await store.muscleDates(exerciseId, workoutId),
    today: toLocal(now, timeZone).date,
  };
  const { suggestion, reason, last } = exercise.measure === 'time'
    ? nextHold(holds, today, training, muscles.primary)
    : nextSet({
      history, today, training, setup, muscles: muscles.primary, repMin: exercise.rep_min, repMax: exercise.rep_max,
      elsewhere: history.length === 0 && onMachine ? await store.lastElsewhere(of, unit) : null,
    });

  const next = today.length + 1;
  const count = Math.max(last.length, today.length, 1);
  return {
    ...machineNamer(names)(exercise.name, machineId),
    gymId, measure: exercise.measure, noWeight: exercise.kind === 'bodyweight' || exercise.kind === 'other',
    machineId, machines: options?.all ?? [], canPick: options !== null && options.known + Number(machineId === null) > 1, mustPick,
    same: machineId === null || own.length > 0 ? null : await askSame(store, { exerciseId, machineId }, gymId, names, unit),
    muscles, note: machine?.note ?? exercise.note, setup,
    rows: Array.from({ length: count }, (_, i) => ({
      last: last[i]?.text ?? null, today: today[i] ?? null,
      hint: i === next - 1 && last[i] && suggestion ? hintText(suggestion, last[i], unit) : null,
    })),
    today, next, suggestion, reason,
    bests: readBests(exercise.measure, history, holds, today, workout.date, unit), rest,
  };
}

/** A set of last time, as it is shown and as the next one is compared with it. */
interface LastSet { text: string; weight: number | null; reps: number; seconds: number | null }

interface Next { suggestion: PlannedSet | { seconds: number } | null; reason: string | null; last: LastSet[] }

function nextSet({ history, today, training, setup, muscles, repMin, repMax, elsewhere }: {
  history: PastSession[]; today: TodaySet[]; training: Training; setup: Setup; muscles: Muscle[];
  repMin: number; repMax: number; elsewhere: PastSession | null;
}): Next {
  const { unit, step, emptyWeight: minWeight } = setup;
  const input = { ...training, history, elsewhere, repMin, repMax, step, minWeight };
  const plan = suggestSets(input);
  const logged = today.filter(({ reps }) => reps !== null)
    .map(({ weight, unit: from, reps }) => ({ weight: inUnit(weight, from, unit), reps: reps! }));
  const next = plan.mode === 'guess' ? nextAfterGuess(plan.sets[0], logged, { step, minWeight }) : nextPlanned(plan.sets, logged);

  const done = history.map(({ sets }) => sets.filter(({ reps }) => reps > 0)).findLast((sets) => sets.length > 0) ?? [];
  const isLess = (part: 'weight' | 'reps') => plan.sets.some((set, i) => set[part] < done[i][part]);
  const target = plan.mode === 'comeback' ? comebackTarget(input) : null;
  return {
    suggestion: next && { weight: round(next.weight, 2), reps: next.reps },
    reason: reasonText(plan, {
      muscles, less: plan.mode !== 'lighter' ? null : isLess('weight') ? 'Lighter' : isLess('reps') ? 'Fewer reps' : null,
      target: target === null ? undefined : `${formatNumber(round(target, 1))} ${unit}`,
    }),
    last: done.map(({ weight, reps, converted }) => ({
      text: amountText({ weight: shown({ weight, converted }), reps, seconds: null }),
      // The next one is rounded to a step, so it would seem to be a little more or less.
      weight: converted ? null : weight, reps, seconds: null,
    })),
  };
}

const shown = ({ weight, converted }: Pick<PastSet, 'weight' | 'converted'>): number => (converted ? round(weight, 1) : weight);

function nextHold(
  holds: { date: LocalDate; seconds: number[] }[], today: TodaySet[], training: Training, muscles: Muscle[],
): Next {
  const last = holds.findLast(({ seconds }) => seconds.some((held) => held > 0)) ?? null;
  const plan = suggestHold({ ...training, last });
  const seconds = plan.seconds ?? today.at(-1)?.seconds ?? null;
  const isLess = plan.mode === 'lighter' && plan.seconds! < Math.max(...last!.seconds);
  return {
    suggestion: seconds === null ? null : { seconds },
    reason: reasonText(plan, { muscles, less: isLess ? 'Shorter' : null }),
    last: (last?.seconds ?? []).filter((held) => held > 0)
      .map((held) => ({ text: `${held} s`, weight: null, reps: 0, seconds: held })),
  };
}

function hintText(next: PlannedSet | { seconds: number }, last: LastSet, unit: Unit): string | null {
  if ('seconds' in next) {
    const more = next.seconds - (last.seconds ?? next.seconds);
    return more > 0 ? `${more} s more` : null;
  }
  if (last.weight === null) return null;
  const heavier = round(next.weight - last.weight, 2);
  if (heavier > 0) return `${formatNumber(heavier)} ${unit} more`;
  const more = next.reps - last.reps;
  if (heavier < 0 || more <= 0) return null;
  return more === 1 ? 'One more rep' : `${more} more reps`;
}

const UPPER_BACK: readonly Muscle[] = ['lats', 'middle back', 'traps'];

/** Why the suggestion is not simply a little more than last time. `less` is what it has less of. */
export function reasonText(
  { mode, daysAway, rested }: Reason<string>, { less, muscles, target }: { less: string | null; muscles: Muscle[]; target?: string },
): string | null {
  if (mode === 'guess') return 'A guess from another machine';
  if (mode === 'comeback') return `Building back up to ${target}`;
  if (mode !== 'lighter' && mode !== 'repeat') return null;
  // Every break is longer than two weeks.
  const weeks = `after ${Math.round(daysAway! / 7)} weeks`;
  if (less === null) return `Same as last time, ${weeks} off`;
  if (less === 'Fewer reps' || rested !== 'muscle') return `${less} today, ${weeks} off`;
  // Breaks count these as one muscle.
  const names = [...new Set(muscles.map((muscle) => (UPPER_BACK.includes(muscle) ? 'back' : muscle)))];
  return `${less} today, ${weeks} without ${listText(names)}`;
}

/** Which line of the best weights has the reps in the box, if any. */
export function markedRow(bests: Bests, reps: number | null): number | null {
  const i = bests.kind === 'weight' ? bests.rows.findIndex((row) => row.reps === reps) : -1;
  return i < 0 ? null : i;
}

const MOST_ROWS = 5;

function readBests(
  measure: Measure, history: PastSession[], holds: { date: LocalDate; seconds: number[] }[], today: TodaySet[],
  date: LocalDate, unit: Unit,
): Bests {
  const lifts = [
    ...history.flatMap((session) => session.sets.map((set) => ({ weight: shown(set), reps: set.reps, date: session.date }))),
    ...today.map((set) => ({ weight: inUnit(set.weight, set.unit, unit), reps: set.reps ?? 0, date })),
  ];
  if (measure === 'reps' && lifts.some(({ weight }) => weight > 0)) {
    return {
      kind: 'weight',
      rows: repBests(lifts).map((best) => (
        { reps: best.reps, weight: best.weight, date: dateText(best.date, date), own: best.fromReps === best.reps })),
    };
  }
  const amounts = measure === 'reps' ? lifts.map(({ reps, date: day }) => ({ amount: reps, day })) : [
    ...holds.flatMap((session) => session.seconds.map((amount) => ({ amount, day: session.date }))),
    ...today.map(({ seconds }) => ({ amount: seconds ?? 0, day: date })),
  ];
  // The first day that each amount was done on. They come oldest first.
  const first = new Map<number, LocalDate>();
  for (const { amount, day } of amounts) if (amount > 0 && !first.has(amount)) first.set(amount, day);
  return {
    kind: measure === 'reps' ? 'reps' : 'seconds',
    rows: [...first].sort(([a], [b]) => b - a).slice(0, MOST_ROWS).map(([amount, day]) => ({ amount, date: dateText(day, date) })),
  };
}

/** What to put on each side. `makes` is what that weighs, when the weight itself cannot be made. Null without plates. */
export function platesFor(
  { plates: shows, emptyWeight, unit }: Setup, weight: number | null,
): { plates: number[]; makes: number | null } | null {
  if (!shows) return null;
  const empty = emptyWeight ?? 0;
  const { plates, total } = platesPerSide(weight ?? 0, empty, DEFAULT_PLATES[unit]);
  return { plates, makes: weight === null || weight < empty || Math.abs(weight - total) < 0.01 ? null : total };
}

// The rest timer

/** What a new exercise has. One that was never changed follows the setting. */
const USUAL_REST = 90;

async function readRest(store: Store, sets: LoggedSet[]): Promise<Rest | null> {
  const last = sets.reduce<LoggedSet | null>((latest, set) => (
    (set.logged_at ?? 0) >= (latest?.logged_at ?? 0) ? set : latest), null);
  if (!last || last.logged_at === null) return null;
  const own = (await store.get<{ rest_seconds: number }>('exercises', last.exercise_id))?.rest_seconds ?? USUAL_REST;
  return {
    setId: last.id, at: last.logged_at, seconds: own === USUAL_REST ? await settings(store).get('restSeconds') : own,
  };
}

/** Whole seconds of rest left, 0 when it is over. */
export function restLeft({ at, seconds }: Pick<Rest, 'at' | 'seconds'>, now: number): number {
  return Math.min(seconds, Math.max(0, Math.ceil(seconds - (now - at) / 1000)));
}

// Machines

/** The import gives them these ids. One that was only taken out of its gym is in no gym either. */
const isOld = ({ id }: MachineChoice): boolean => id.startsWith('fn-m-');

/** The machines to pick from. `known` leaves out the one still to be made. */
async function readMachines(store: Store, exerciseId: string, gymId: string | null): Promise<{ all: MachineOption[]; known: number }> {
  const here = await store.machinesAt(exerciseId, gymId);
  const old = gymId === null ? [] : (await store.machinesAt(exerciseId, null)).filter(isOld);
  const options = [...here, ...old].map((machine): MachineOption => ({
    id: machine.id, name: machine.name ?? 'Without a name', detail: old.includes(machine) ? 'From FitNotes' : null,
  }));
  if (here.some(({ name }) => name === null)) return { all: options, known: options.length };
  return { all: [...options, { id: UNNAMED, name: 'Another machine', detail: 'Not added yet' }], known: options.length };
}

/** The heaviest set of a machine's last workout, such as "90 lb, 10 reps". */
async function lastOn(store: Store, of: Of, unit: Unit): Promise<{ date: LocalDate; text: string } | null> {
  const last = (await store.history({ exerciseId: of.exerciseId, machineId: of.machineId }, unit)).at(-1);
  if (!last) return null;
  const top = last.sets.reduce((heaviest, set) => (set.weight > heaviest.weight ? set : heaviest));
  return { date: last.date, text: `${formatNumber(shown(top))} ${unit}, ${top.reps} ${top.reps === 1 ? 'rep' : 'reps'}` };
}

async function askSame(
  store: Store, { exerciseId, machineId }: { exerciseId: string; machineId: string }, gymId: string | null,
  names: Map<string, MachineName>, unit: Unit,
): Promise<SameQuestion | null> {
  const { name, gyms } = names.get(machineId)!;
  if (gymId === null || gyms.length === 0) return null;
  if ((await store.machinesAt(exerciseId, gymId)).some(({ id }) => id === machineId)) return null;
  const last = await lastOn(store, { exerciseId, machineId }, unit);
  const gym = listText(gyms);
  return { machineId, name: name ?? 'Without a name', gym, last: last ? [`Last time at ${gym}`, last.text] : [`At ${gym}`] };
}

/**
 * Puts a machine of another gym in this one as well. When it is not the same, a new one with its name and settings goes
 * there. Gives the one to go on with.
 */
export function answerSame(
  store: Store, { machineId, gymId, same }: { machineId: string; gymId: string; same: boolean },
): Promise<string> {
  return store.transaction(async (inside) => {
    const machine = await inside.get<Machine & { brand: string | null; model: string | null }>('machines', machineId);
    if (!machine) throw new Error(`No machine ${machineId}`);
    const { exercise_id, name, brand, model, unit, step, step_unit, plates, empty_weight, empty_unit } = machine;
    const id = same ? machineId : await inside.put('machines', {
      exercise_id, name, brand, model, unit, step, step_unit, plates, empty_weight, empty_unit,
    });
    await inside.put('machine_gyms', { machine_id: id, gym_id: gymId });
    await inside.put('exercise_gyms', { exercise_id, gym_id: gymId, available: 1 });
    return id;
  });
}

/** Makes the machine that a set was just logged on count as an old one, which keeps its name. */
export function attachOld(store: Store, { setId, oldId }: { setId: string; oldId: string }): Promise<void> {
  return store.transaction(async (inside) => {
    const set = await inside.get<{ machine_id: string | null }>('sets', setId);
    if (!set || set.machine_id === null) throw new Error(`No set ${setId} on a machine`);
    await inside.mergeMachines(set.machine_id, oldId);
  });
}

// Logging and changing sets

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
    const exercise = await inside.get<ExerciseRow>('exercises', exerciseId);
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

async function oldMachines(store: Store, exerciseId: string, unit: Unit, today: LocalDate): Promise<OldMachine[]> {
  const old = (await store.machinesAt(exerciseId, null)).filter(isOld);
  return Promise.all(old.map(async ({ id, name }) => {
    const last = await lastOn(store, { exerciseId, machineId: id }, unit);
    return { id, name: capital(name ?? 'Without a name'), last: last ? [`Last time ${dateText(last.date, today)}`, last.text] : [] };
  }));
}

interface SetOf { workoutId: string; setId: string }

/** Each gives false, and changes nothing, when the workout is over or the set is gone. */
function change(store: Store, { workoutId, setId }: SetOf, now: number, work: (inside: Store) => Promise<unknown>): Promise<boolean> {
  return store.transaction(async (inside) => {
    if (!await stillOpen(inside, workoutId, now) || !await inside.get('sets', setId)) return false;
    await work(inside);
    return true;
  });
}

/** The weight is in the unit the set was logged in. */
export function editSet(store: Store, { weight, reps, seconds, ...of }: SetOf & Amounts, now: number): Promise<boolean> {
  return change(store, of, now, async (inside) => {
    check({ weight, reps, seconds });
    await inside.put('sets', { id: of.setId, weight, reps, seconds });
  });
}

export const deleteSet = (store: Store, of: SetOf, now: number): Promise<boolean> =>
  change(store, of, now, (inside) => inside.remove('sets', of.setId));

export function undoDelete(store: Store, { workoutId, setId }: SetOf, now: number): Promise<boolean> {
  return store.transaction(async (inside) => {
    if (!await stillOpen(inside, workoutId, now)) return false;
    await inside.put('sets', { id: setId });
    return true;
  });
}
