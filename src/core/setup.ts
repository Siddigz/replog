import library from '../library/exercises.json';
import type { Kind, Unit } from './types';
import { convert, roundToStep } from './units';

// Named as they are stored, so that a saved exercise or machine can be passed as it is.
// `plates` is 0 or 1. The bar and the empty weight are both what is lifted with no plates on. A barbell has the usual
// bar, whatever is stored: it could be changed once. Only that of an EZ bar can be set.
export interface ExerciseSetup {
  id: string; kind: Kind; step: number | null; step_unit: Unit | null;
  plates: number; bar_weight: number | null; bar_unit: Unit | null;
}
export interface MachineSetup {
  unit: Unit | null; step: number | null; step_unit: Unit | null;
  plates: number | null;                                                 // null to follow the exercise
  empty_weight: number | null; empty_unit: Unit | null;
}
export interface Setup {
  unit: Unit;
  step: number;                                                          // in that unit, as is the next
  plates: boolean;                                                       // whether to show the plates to put on
  // With no plates on. Null when plates are off, except for a barbell, which always has its bar.
  emptyWeight: number | null;
}

export const DEFAULT_STEP: Record<Unit, number> = { lb: 5, kg: 2.5 };
export const DEFAULT_BAR: Record<Unit, number> = { lb: 45, kg: 20 };

/** The steps to choose from. */
export const STEPS: Record<Unit, readonly number[]> = {
  lb: [1, 2, 2.5, 3, 4, 5, 6, 7, 7.5, 8, 9, 10, 12.5, 15, 20, 25, 30, 35, 40, 45, 50],
  kg: [0.5, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 7.5, 8, 9, 10, 12.5, 15, 20, 25],
};

export const SMALLEST = 0.25;             // converted empty weights are rounded to this

/** A weight given in one unit, as a sensible one in another. With no unit it is already in the other. */
function inUnit(weight: number, from: Unit | null, to: Unit): number {
  if (from === null || from === to || weight === 0) return weight;
  return Math.max(roundToStep(convert(weight, from, to), SMALLEST), SMALLEST);
}

/** A step given in one unit, as the closest one to choose in another. The usual one stays the usual one. */
function stepIn(step: number, from: Unit | null, to: Unit): number {
  if (from === null || from === to) return step;
  if (step === DEFAULT_STEP[from]) return DEFAULT_STEP[to];
  const exact = convert(step, from, to);
  return STEPS[to].reduce((closest, one) => (Math.abs(one - exact) < Math.abs(closest - exact) ? one : closest));
}

// Those that are not the usual one, such as an EZ bar.
const BARS = new Map(library.flatMap(({ id, bar_weight: weight, bar_unit: unit }) => (weight === null ? [] : [[id, { weight, unit: unit as Unit }]])));

/** EZ bars differ from gym to gym. Other bars weigh what they weigh. */
export const canSetBar = ({ id, kind }: Pick<ExerciseSetup, 'id' | 'kind'>): boolean => kind === 'barbell' && BARS.has(id);

function barWeight({ id, bar_weight: own, bar_unit: ownUnit }: ExerciseSetup, unit: Unit): number {
  const bar = BARS.get(id);
  if (!bar) return DEFAULT_BAR[unit];
  return own === null ? inUnit(bar.weight, bar.unit, unit) : inUnit(own, ownUnit, unit);
}

function emptyWeight(exercise: ExerciseSetup, machine: MachineSetup | null, unit: Unit): number {
  if (machine !== null && machine.empty_weight !== null) return inUnit(machine.empty_weight, machine.empty_unit, unit);
  return exercise.bar_weight === null ? 0 : inUnit(exercise.bar_weight, exercise.bar_unit, unit);
}

/** What an exercise is loaded with. What a machine sets itself comes before what its exercise does. */
export function setupFor(exercise: ExerciseSetup, machine: MachineSetup | null, defaultUnit: Unit): Setup {
  const unit = machine?.unit ?? defaultUnit;
  const stepped = machine !== null && machine.step !== null ? machine : exercise;
  const plates = (machine?.plates ?? exercise.plates) === 1;
  return {
    unit,
    step: stepped.step === null ? DEFAULT_STEP[unit] : stepIn(stepped.step, stepped.step_unit, unit),
    plates,
    emptyWeight: exercise.kind === 'barbell' ? barWeight(exercise, unit) : plates ? emptyWeight(exercise, machine, unit) : null,
  };
}
