// One exercise of the workout in progress: last time, today, and what to do in the next set.
import { toLocal } from '../core/dates';
import { canHaveHelp } from '../core/help';
import { DEFAULT_PLATES, pairFor, platesPerSide } from '../core/plates';
import { repBests } from '../core/records';
import { setupFor } from '../core/setup';
import type { ExerciseSetup, Setup } from '../core/setup';
import { comebackTarget, loadable, nextAfterGuess, nextPlanned, suggestHold, suggestSets } from '../core/suggest';
import type { PastSession, PlannedSet, Reason, Training } from '../core/suggest';
import type { LocalDate, Measure, Muscle, Unit } from '../core/types';
import { convert } from '../core/units';
import type { Machine } from '../data/machines';
import { usesMachines } from '../data/store';
import type { Store } from '../data/store';
import { amountText, inUnit, round, shown } from './amounts';
import { loadOf, nextSide, onSide, sidesIn } from './help';
import type { NextSides, Side, Sides } from './help';
import { UNNAMED, askSame, chooseMachine, isOld, machineToSet, readMachines, setsOn } from './machines';
import type { MachineOption, Of, SameQuestion } from './machines';
import { dateText, listText, machineNamer } from './names';
import type { Title } from './names';
import { formatNumber } from './numbers';
import { withRecords } from './records';
import type { DoneSet } from './records';
import { settings } from './settings';

export interface TodaySet extends DoneSet {
  text: string;
  /** Where minus stops when it is changed: the weight with no plates on, in the unit of the set. */
  least: number;
  /** For an exercise that can have help, with the other weight in the unit of the set. */
  sides: Sides | null;
}

/** One line for each set, with what was done last time beside today. */
export interface SetRow {
  last: string | null;
  today: TodaySet | null;
  /** What to do better than last time, for the next set. */
  hint: string | null;
}

export type Bests =
  /** `own` is false for a weight that was done for more reps. */
  | { kind: 'weight'; rows: { reps: number; weight: number; load: string | null; date: string; own: boolean }[] }
  | { kind: 'reps' | 'seconds'; rows: { amount: number; date: string }[] };

export interface ExerciseView extends Title {
  gymId: string | null;
  measure: Measure;
  /** The usual set has no weight. */
  noWeight: boolean;
  /** What the box starts with: the suggested weight, or else the bar of a barbell. Null leaves it empty. */
  startWeight: number | null;
  /** Added weight or help, for an exercise that can have both. */
  sides: NextSides | null;
  /** Null when the exercise uses none, or when the first set makes it. */
  machineId: string | null;
  machines: MachineOption[];
  canPick: boolean;
  /** There are several here and none was used yet. */
  mustPick: boolean;
  /** There is none here, and a setting could be about one from elsewhere. A set needs no answer to that. */
  mustPickToSet: boolean;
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
}

interface ExerciseRow extends ExerciseSetup {
  name: string; measure: Measure; primary_muscles: string; secondary_muscles: string;
  rep_min: number; rep_max: number; note: string | null;
}

/** Null when the workout has ended or was removed. */
export async function readExercise(
  store: Store, { exerciseId, machineId: wanted, workoutId }: Of & { workoutId: string }, now: number, timeZone: string,
): Promise<ExerciseView | null> {
  const [workout, exercise] = await Promise.all([
    store.get<{ date: LocalDate; ended_at: number | null }>('workouts', workoutId),
    store.get<ExerciseRow>('exercises', exerciseId),
  ]);
  if (!workout || workout.ended_at !== null) return null;
  if (!exercise) throw new Error('This exercise was deleted');

  const gymId = await store.gymOf(workoutId);
  const onMachine = usesMachines(exercise.kind);
  const [sets, names, defaultUnit] = await Promise.all([
    store.setsOf(workoutId), store.machineNames(), settings(store).get('unit'),
  ]);
  const { machineId, mustPick } = onMachine
    ? await chooseMachine(store, { exerciseId, machineId: wanted }, gymId, names) : { machineId: null, mustPick: false };
  // A new machine has no history yet, but it can start from another one.
  const isNew = onMachine && machineId === null;
  // What is set before the first set is set on this one, so it shows. Whether it is the one here is asked after that set.
  const toSet = isNew && wanted !== UNNAMED ? await machineToSet(store, exerciseId, gymId, names) : { machineId: null, mustPick: false };
  const machineSet = machineId ?? toSet.machineId;
  const machine = machineSet === null ? null : await store.get<Machine>('machines', machineSet);

  const of = { exerciseId, machineId, exceptWorkoutId: workoutId };
  const setup = setupFor(exercise, machine, defaultUnit);
  const { unit } = setup;
  const options = onMachine ? await readMachines(store, { exerciseId, gymId }, names, unit) : null;
  // An imported one that was picked may not be the one here after all.
  const isNowhere = machineId !== null && isOld({ id: machineId }) && !names.get(machineId)?.gyms.length;
  const own = setsOn(sets, of, onMachine, names);
  const history = isNew ? [] : await store.history(of, unit);
  const holds = !isNew && (exercise.measure === 'time' || own.some(({ seconds }) => seconds !== null)) ? await store.holds(of) : [];
  const marked = withRecords(own, history, holds, unit);
  const hasHelp = canHaveHelp(exerciseId);
  const sidesOf = sidesIn(exerciseId, history, marked, setup);
  const today: TodaySet[] = marked
    .map((set) => ({
      ...set, text: textIn(exerciseId, unit)({ ...set, weight: inUnit(set.weight, set.unit, unit) }), sides: sidesOf(set.weight, set.unit),
      least: setupFor(exercise, machine && { ...machine, unit: null }, set.unit).emptyWeight ?? 0,
    }));

  const muscles = {
    primary: JSON.parse(exercise.primary_muscles) as Muscle[], secondary: JSON.parse(exercise.secondary_muscles) as Muscle[],
  };
  const training: Training = {
    exerciseDates: await store.exerciseDates(exerciseId, workoutId),
    muscleDates: await store.muscleDates(exerciseId, workoutId),
    today: toLocal(now, timeZone).date,
  };
  const elsewhere = history.length === 0 && onMachine ? await store.lastElsewhere(of, unit) : null;
  /** With a side, from what was done on it alone, and staying on it. */
  const nextOn = (side?: Side): Next => nextSet({
    ...(side ? onSide(side, { history, today }) : { history, today }), exerciseId, training, setup, elsewhere,
    side, canAdd: hasHelp && side !== 'help', pair: exercise.kind === 'barbell' ? pairFor(setup.unit, setup.step) : null,
    muscles: muscles.primary, repMin: exercise.rep_min, repMax: exercise.rep_max,
  });
  const whole = exercise.measure === 'time' ? nextHold(holds, today, training, muscles.primary) : nextOn();
  // What was done last, whichever side it was on, only says which side comes next.
  const start = hasHelp
    ? nextSide(history.map(withReps).filter(({ sets: done }) => done.length > 0), today.filter(({ reps }) => reps !== null)) ?? sidesOf(weightOf(whole) ?? 0, unit)!.start : null;
  const { suggestion, reason } = start ? nextOn(start) : whole;
  const { last } = whole;

  const noWeight = exercise.kind === 'bodyweight' || exercise.kind === 'other';
  const next = today.length + 1;
  const startWeight = suggestion && 'weight' in suggestion ? suggestion.weight : noWeight ? 0 : exercise.kind === 'barbell' ? setup.emptyWeight : null;
  const count = Math.max(last.length, today.length, 1);
  return {
    ...machineNamer(names)(exercise.name, machineId),
    gymId, measure: exercise.measure, noWeight,
    startWeight, sides: start && { start, other: onOther(nextOn(start === 'help' ? 'added' : 'help')) },
    machineId, machines: options?.all ?? [], mustPick,
    canPick: options !== null && (options.known + Number(machineId === null) > 1 || isNowhere),
    mustPickToSet: toSet.mustPick,
    same: machineId === null || own.length > 0 ? null : await askSame(store, { exerciseId, machineId }, gymId, names, unit),
    muscles, note: machine?.note ?? exercise.note, setup,
    rows: Array.from({ length: count }, (_, i) => ({
      last: last[i]?.text ?? null, today: today[i] ?? null,
      hint: i === next - 1 && last[i] && suggestion ? hintText(suggestion, last[i], exerciseId, unit) : null,
    })),
    today, next, suggestion, reason,
    bests: readBests(exerciseId, exercise.measure, history, holds, today, workout.date, unit),
  };
}

/** Writes a set of an exercise whose weight is in this unit. */
const textIn = (exerciseId: string, unit: Unit) => (set: { weight: number; reps: number | null; seconds: number | null }): string =>
  amountText({ ...set, load: loadOf(exerciseId, set.weight, unit) });

/** A set of last time, as it is shown and as the next one is compared with it. */
interface LastSet { text: string; weight: number | null; reps: number; seconds: number | null }

interface Next { suggestion: PlannedSet | { seconds: number } | null; reason: string | null; last: LastSet[] }

const withReps = (session: PastSession): PastSession => ({ ...session, sets: session.sets.filter(({ reps }) => reps > 0) });

const weightOf = ({ suggestion }: Next): number | null => (suggestion && 'weight' in suggestion ? suggestion.weight : null);

/** Without anything done on the other side it is body weight, for the reps that are in the box. */
const onOther = (next: Next): NextSides['other'] => (next.suggestion && 'weight' in next.suggestion
  ? { ...next.suggestion, reason: next.reason } : { weight: 0, reps: null, reason: null });

/** At body weight with Help chosen, which has no weight to go on to. */
const MOST_REPS = 20;

function nextSet({ exerciseId, side, canAdd, history, today, training, setup, pair, muscles, repMin, repMax, elsewhere }: {
  exerciseId: string;
  /** When the sets are those of one side. */
  side?: Side;
  /** Whether weight is added after body weight. */
  canAdd: boolean;
  history: PastSession[]; today: TodaySet[]; training: Training; setup: Setup; pair: number | null; muscles: Muscle[];
  repMin: number; repMax: number; elsewhere: PastSession | null;
}): Next {
  const { unit, step, emptyWeight: minWeight } = setup;
  const input = { ...training, history, elsewhere, repMin, repMax, step, minWeight, pair, help: canAdd, isSide: side !== undefined, ...(side === 'help' && { mostReps: MOST_REPS }) };
  const plan = suggestSets(input);
  const logged = today.filter(({ reps }) => reps !== null)
    // As earlier workouts are, since the unit can be changed in between.
    .map(({ weight, unit: from, reps }): PlannedSet => loadable({
      weight: convert(weight, from, unit), reps: reps!, suggestedReps: null, ...(from !== unit && { converted: true }),
    }, { step, minWeight, pair }));
  const next = plan.mode === 'guess' ? nextAfterGuess(plan.sets[0], logged, { step, minWeight }) : nextPlanned(plan.sets, logged, minWeight, pair);

  const done = history.map(({ sets }) => sets.filter(({ reps }) => reps > 0)).findLast((sets) => sets.length > 0) ?? [];
  const isLess = (part: 'weight' | 'reps') => plan.sets.some((set, i) => set[part] < done[i][part]);
  const isLighter = plan.mode === 'lighter' && isLess('weight');
  const isHelp = () => plan.sets.every(({ weight }, i) => weight < 0 || weight >= done[i].weight);
  const less = plan.mode !== 'lighter' ? null : isLighter ? (isHelp() ? 'More help' : 'Lighter') : isLess('reps') ? 'Fewer reps' : null;
  const target = plan.mode === 'comeback' ? comebackTarget(input) : null;
  // The next set follows from the ones of today, so the reason for the plan is only true while they kept to it.
  const isAsPlanned = logged.length < plan.sets.length && logged.every(({ weight, reps }, i) => {
    const planned = plan.sets[i];
    return Math.abs(weight - planned.weight) < 0.01 && (isLighter || plan.mode === 'comeback' || reps <= planned.reps);
  });
  return {
    suggestion: next && { weight: round(next.weight, 2), reps: next.reps },
    reason: isAsPlanned ? reasonText(plan, {
      muscles, less, target: target === null ? undefined : targetText(exerciseId, round(target, 1), unit),
      isRounded: done.some((set, i) => round(shown(set), 2) !== round(plan.sets[i].weight, 2)),
    }) : null,
    last: done.map(({ weight, reps, converted }) => ({
      text: textIn(exerciseId, unit)({ weight: shown({ weight, converted }), reps, seconds: null }),
      // The next one is rounded to a step, so it would seem to be a little more or less.
      weight: converted ? null : weight, reps, seconds: null,
    })),
  };
}

function nextHold(
  holds: { date: LocalDate; seconds: number[] }[], today: TodaySet[], training: Training, muscles: Muscle[],
): Next {
  const last = holds.findLast(({ seconds }) => seconds.some((held) => held > 0)) ?? null;
  const plan = suggestHold({ ...training, last });
  const seconds = plan.seconds ?? today.at(-1)?.seconds ?? null;
  const isLess = plan.mode === 'lighter' && plan.seconds! < Math.max(...last!.seconds);
  const held = (last?.seconds ?? []).filter((one) => one > 0);
  const isAsPlanned = today.length < held.length && today.every((set) => (set.seconds ?? 0) <= plan.seconds!);
  return {
    suggestion: seconds === null ? null : { seconds },
    reason: isAsPlanned ? reasonText(plan, { muscles, less: isLess ? 'Shorter' : null }) : null,
    last: held.map((one) => ({ text: `${one} s`, weight: null, reps: 0, seconds: one })),
  };
}

function targetText(exerciseId: string, weight: number, unit: Unit): string {
  const load = loadOf(exerciseId, weight, unit);
  return load && weight === 0 ? load.toLowerCase() : load ?? `${formatNumber(weight)} ${unit}`;
}

function hintText(next: PlannedSet | { seconds: number }, last: LastSet, exerciseId: string, unit: Unit): string | null {
  if ('seconds' in next) {
    const more = next.seconds - (last.seconds ?? next.seconds);
    return more > 0 ? `${more} s more` : null;
  }
  if (last.weight === null) return null;
  const heavier = round(next.weight - last.weight, 2);
  // From help to added weight the difference is neither.
  if (last.weight < 0 && next.weight > 0) return loadOf(exerciseId, next.weight, unit);
  if (last.weight < 0 && heavier > 0) return `${formatNumber(heavier)} ${unit} less help`;
  if (heavier > 0) return `${formatNumber(heavier)} ${unit} more`;
  const more = next.reps - last.reps;
  if (heavier < 0 || more <= 0) return null;
  return more === 1 ? 'One more rep' : `${more} more reps`;
}

const UPPER_BACK: readonly Muscle[] = ['lats', 'middle back', 'traps'];

/**
 * Why the suggestion is not simply a little more than last time. `less` is what it has less of. `isRounded` is for
 * weights that are not exactly those of last time.
 */
export function reasonText(
  { mode, daysAway, rested }: Reason<string>,
  { less, muscles, target, isRounded = false }: { less: string | null; muscles: Muscle[]; target?: string; isRounded?: boolean },
): string | null {
  if (mode === 'guess') return 'A guess from another machine';
  if (mode === 'comeback') return `Building back up to ${target}`;
  if (mode !== 'lighter' && mode !== 'repeat') return null;
  const what = less === null ? `${isRounded ? 'About the same' : 'Same'} as last time` : `${less} today`;
  // Every break is longer than two weeks.
  const long = `${Math.round(daysAway! / 7)} weeks`;
  const weeks = `after ${long}`;
  // Short, since the boxes below have the name of the side.
  if (rested === 'side') return less === null ? `${what}, ${long} ago` : `${what}, ${weeks}`;
  if (rested === 'exercise') return `${what}, ${weeks} without this exercise`;
  if (less === null || less === 'Fewer reps') return `${what}, ${weeks} off`;
  // Breaks count these as one muscle.
  const names = [...new Set(muscles.map((muscle) => (UPPER_BACK.includes(muscle) ? 'back' : muscle)))];
  return `${what}, ${weeks} without ${listText(names)}`;
}

/** Which line of the best weights has the reps in the box, if any. */
export function markedRow(bests: Bests, reps: number | null): number | null {
  const i = bests.kind === 'weight' ? bests.rows.findIndex((row) => row.reps === reps) : -1;
  return i < 0 ? null : i;
}

const MOST_ROWS = 5;

function readBests(
  exerciseId: string, measure: Measure, history: PastSession[], holds: { date: LocalDate; seconds: number[] }[], today: TodaySet[],
  date: LocalDate, unit: Unit,
): Bests {
  const lifts = [
    ...history.flatMap((session) => session.sets.map((set) => ({ weight: shown(set), reps: set.reps, date: session.date }))),
    ...today.map((set) => ({ weight: inUnit(set.weight, set.unit, unit), reps: set.reps ?? 0, date })),
  ];
  if (measure === 'reps' && lifts.some(({ weight }) => weight !== 0)) {
    return {
      kind: 'weight',
      rows: repBests(lifts).map((best) => (
        { reps: best.reps, weight: best.weight, load: loadOf(exerciseId, best.weight, unit), date: dateText(best.date, date), own: best.fromReps === best.reps })),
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
