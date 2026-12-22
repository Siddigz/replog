import { describe, expect, it } from 'vitest';
import { setupFor } from './setup';
import type { ExerciseSetup, MachineSetup } from './setup';

const barbell: ExerciseSetup = { kind: 'barbell', step: null, step_unit: null, bar_weight: null, bar_unit: null };
const press: ExerciseSetup = { ...barbell, kind: 'machine' };
const machine = (more: Partial<MachineSetup> = {}): MachineSetup => ({ unit: null, step: null, step_unit: null, ...more });

describe('setupFor', () => {
  it('has a default step and bar for each unit', () => {
    expect(setupFor(barbell, null, 'lb')).toEqual({ unit: 'lb', step: 5, bar: 45 });
    expect(setupFor(barbell, null, 'kg')).toEqual({ unit: 'kg', step: 2.5, bar: 20 });
  });

  it('takes the unit of the machine before the one in settings', () => {
    expect(setupFor(press, machine({ unit: 'kg' }), 'lb')).toEqual({ unit: 'kg', step: 2.5, bar: null });
    expect(setupFor(press, machine(), 'lb').unit).toBe('lb');
  });

  it('takes the step of the machine, then of the exercise', () => {
    const own = { ...press, step: 10, step_unit: 'lb' as const };
    expect(setupFor(own, machine({ step: 7, step_unit: 'lb' }), 'lb').step).toBe(7);
    expect(setupFor(own, machine(), 'lb').step).toBe(10);
    expect(setupFor(own, null, 'lb').step).toBe(10);
  });

  it('converts a step to a quarter when its unit differs, never to 0', () => {
    const step = (value: number, unit: 'lb' | 'kg', to: 'lb' | 'kg') =>
      setupFor({ ...barbell, step: value, step_unit: unit }, null, to).step;
    expect(step(5, 'lb', 'kg')).toBe(2.25);
    expect(step(2.5, 'kg', 'lb')).toBe(5.5);
    expect(step(0.1, 'lb', 'kg')).toBe(0.25);
    expect(step(1.1, 'kg', 'kg')).toBe(1.1);
  });

  it('takes a step without a unit as being in the unit used', () => {
    expect(setupFor(press, machine({ unit: 'kg', step: 4 }), 'lb').step).toBe(4);
  });

  it('takes the bar of the exercise, converted when its unit differs', () => {
    const ezBar = { ...barbell, bar_weight: 20, bar_unit: 'lb' as const };
    expect(setupFor(ezBar, null, 'lb').bar).toBe(20);
    expect(setupFor(ezBar, null, 'kg').bar).toBe(9);
  });

  it.each(['dumbbell', 'bodyweight', 'machine', 'cable', 'other'] as const)('has no bar for kind %s', (kind) => {
    expect(setupFor({ ...barbell, kind, bar_weight: 20, bar_unit: 'lb' }, null, 'lb').bar).toBeNull();
  });
});
