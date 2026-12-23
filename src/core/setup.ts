import type { Kind, Unit } from './types';
import { convert, roundToStep } from './units';

// Named as they are stored, so that a saved exercise or machine can be passed as it is.
// `plates` is 0 or 1. The bar and the empty weight are both what is lifted with no plates on.
export interface ExerciseSetup {
  kind: Kind; step: number | null; step_unit: Unit | null;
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
  emptyWeight: number | null;                                            // null when plates are off
}

export const DEFAULT_STEP: Record<Unit, number> = { lb: 5, kg: 2.5 };
export const DEFAULT_BAR: Record<Unit, number> = { lb: 45, kg: 20 };

export const SMALLEST = 0.25;             // converted steps and empty weights are rounded to this

/** A weight given in one unit, as a sensible one in another. With no unit it is already in the other. */
function inUnit(weight: number, from: Unit | null, to: Unit): number {
  if (from === null || from === to || weight === 0) return weight;
  return Math.max(roundToStep(convert(weight, from, to), SMALLEST), SMALLEST);
}

function emptyWeight(exercise: ExerciseSetup, machine: MachineSetup | null, unit: Unit): number {
  if (machine !== null && machine.empty_weight !== null) return inUnit(machine.empty_weight, machine.empty_unit, unit);
  if (exercise.bar_weight !== null) return inUnit(exercise.bar_weight, exercise.bar_unit, unit);
  return exercise.kind === 'barbell' ? DEFAULT_BAR[unit] : 0;
}

/** What an exercise is loaded with. What a machine sets itself comes before what its exercise does. */
export function setupFor(exercise: ExerciseSetup, machine: MachineSetup | null, defaultUnit: Unit): Setup {
  const unit = machine?.unit ?? defaultUnit;
  const stepped = machine !== null && machine.step !== null ? machine : exercise;
  const plates = (machine?.plates ?? exercise.plates) === 1;
  return {
    unit,
    step: stepped.step === null ? DEFAULT_STEP[unit] : inUnit(stepped.step, stepped.step_unit, unit),
    plates,
    emptyWeight: plates ? emptyWeight(exercise, machine, unit) : null,
  };
}
