import type { Kind, Unit } from './types';
import { convert, roundToStep } from './units';

// Named as they are stored, so that a saved exercise or machine can be passed as it is.
export interface ExerciseSetup {
  kind: Kind; step: number | null; step_unit: Unit | null; bar_weight: number | null; bar_unit: Unit | null;
}
export interface MachineSetup { unit: Unit | null; step: number | null; step_unit: Unit | null }
export interface Setup { unit: Unit; step: number; bar: number | null }       // both in that unit

export const DEFAULT_STEP: Record<Unit, number> = { lb: 5, kg: 2.5 };
export const DEFAULT_BAR: Record<Unit, number> = { lb: 45, kg: 20 };

const SMALLEST = 0.25;                    // converted steps and bars are rounded to this

/** A weight given in one unit, as a sensible one in another. With no unit it is already in the other. */
function inUnit(weight: number, from: Unit | null, to: Unit): number {
  if (from === null || from === to) return weight;
  return Math.max(roundToStep(convert(weight, from, to), SMALLEST), SMALLEST);
}

/** What an exercise is loaded with: the unit, the step between weights and, for a barbell, the empty bar. */
export function setupFor(exercise: ExerciseSetup, machine: MachineSetup | null, defaultUnit: Unit): Setup {
  const unit = machine?.unit ?? defaultUnit;
  const stepped = machine !== null && machine.step !== null ? machine : exercise;
  return {
    unit,
    step: stepped.step === null ? DEFAULT_STEP[unit] : inUnit(stepped.step, stepped.step_unit, unit),
    bar: exercise.kind !== 'barbell' ? null
      : exercise.bar_weight === null ? DEFAULT_BAR[unit]
        : inUnit(exercise.bar_weight, exercise.bar_unit, unit),
  };
}
