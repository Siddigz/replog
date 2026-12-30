import { describe, expect, it } from 'vitest';
import { canSetBar, setupFor } from './setup';
import type { ExerciseSetup, MachineSetup } from './setup';

const barbell: ExerciseSetup = {
  id: 'bench', kind: 'barbell', step: null, step_unit: null, plates: 1, bar_weight: null, bar_unit: null,
};
const press: ExerciseSetup = { ...barbell, kind: 'machine', plates: 0 };
const machine = (more: Partial<MachineSetup> = {}): MachineSetup => ({
  unit: null, step: null, step_unit: null, plates: null, empty_weight: null, empty_unit: null, ...more,
});

describe('setupFor', () => {
  it('has a default step and empty bar for each unit', () => {
    expect(setupFor(barbell, null, 'lb')).toEqual({ unit: 'lb', step: 5, plates: true, emptyWeight: 45 });
    expect(setupFor(barbell, null, 'kg')).toEqual({ unit: 'kg', step: 2.5, plates: true, emptyWeight: 20 });
  });

  it('takes the unit of the machine before the one in settings', () => {
    expect(setupFor(press, machine({ unit: 'kg' }), 'lb'))
      .toEqual({ unit: 'kg', step: 2.5, plates: false, emptyWeight: null });
    expect(setupFor(press, machine(), 'lb').unit).toBe('lb');
  });

  it('takes the step of the machine, then of the exercise', () => {
    const own = { ...press, step: 10, step_unit: 'lb' as const };
    expect(setupFor(own, machine({ step: 7, step_unit: 'lb' }), 'lb').step).toBe(7);
    expect(setupFor(own, machine(), 'lb').step).toBe(10);
    expect(setupFor(own, null, 'lb').step).toBe(10);
  });

  it('takes the closest step to choose when its unit differs, and the usual one for the usual one', () => {
    const step = (value: number, unit: 'lb' | 'kg', to: 'lb' | 'kg') =>
      setupFor({ ...barbell, step: value, step_unit: unit }, null, to).step;
    expect(step(5, 'lb', 'kg')).toBe(2.5);
    expect(step(2.5, 'kg', 'lb')).toBe(5);
    expect(step(6, 'lb', 'kg')).toBe(2.5);
    expect(step(10, 'lb', 'kg')).toBe(5);
    expect(step(0.1, 'lb', 'kg')).toBe(0.5);
    expect(step(1.1, 'kg', 'kg')).toBe(1.1);
  });

  it('takes a step without a unit as being in the unit used', () => {
    expect(setupFor(press, machine({ unit: 'kg', step: 4 }), 'lb').step).toBe(4);
  });

  it('takes the bar of a barbell from the library, converted when its unit differs', () => {
    const ezBar = { ...barbell, id: 'EZ-Bar_Curl', bar_weight: 20, bar_unit: 'lb' as const };
    expect(setupFor(ezBar, null, 'lb').emptyWeight).toBe(20);
    expect(setupFor(ezBar, null, 'kg').emptyWeight).toBe(9);
  });

  it('takes the weight entered for an EZ bar, and ignores one that is stored for another bar', () => {
    const stored = { bar_weight: 25, bar_unit: 'lb' as const };
    const ezBar = { ...barbell, id: 'EZ-Bar_Curl' };
    expect(setupFor({ ...ezBar, ...stored }, null, 'lb').emptyWeight).toBe(25);
    expect(setupFor({ ...ezBar, ...stored, plates: 0 }, null, 'lb').emptyWeight).toBe(25);
    expect(setupFor({ ...ezBar, bar_weight: 10, bar_unit: 'kg' }, null, 'lb').emptyWeight).toBe(22);
    expect(setupFor(ezBar, null, 'lb').emptyWeight).toBe(20);
    expect(setupFor({ ...barbell, ...stored }, null, 'lb').emptyWeight).toBe(45);
    expect([canSetBar(ezBar), canSetBar(barbell), canSetBar({ ...ezBar, kind: 'dumbbell' })]).toEqual([true, false, false]);
  });

  it('keeps the bar of a barbell when plates are off', () => {
    const off = { ...barbell, plates: 0 };
    expect(setupFor(off, null, 'lb')).toMatchObject({ plates: false, emptyWeight: 45 });
    expect(setupFor(off, null, 'kg')).toMatchObject({ plates: false, emptyWeight: 20 });
    expect(setupFor({ ...off, id: 'EZ-Bar_Curl' }, null, 'lb')).toMatchObject({ plates: false, emptyWeight: 20 });
  });

  it('has no empty weight when plates are off, for any other kind', () => {
    const off = { ...press, bar_weight: 20, bar_unit: 'lb' as const };
    expect(setupFor(off, null, 'lb')).toMatchObject({ plates: false, emptyWeight: null });
    expect(setupFor(press, machine({ empty_weight: 30, empty_unit: 'lb' }), 'lb'))
      .toMatchObject({ plates: false, emptyWeight: null });
  });

  it.each(['dumbbell', 'bodyweight', 'machine', 'cable', 'other'] as const)(
    'counts from 0 for kind %s switched on, unless a weight is stored', (kind) => {
      const on = { ...barbell, kind };
      expect(setupFor(on, null, 'lb')).toMatchObject({ plates: true, emptyWeight: 0 });
      expect(setupFor({ ...on, bar_weight: 25, bar_unit: 'lb' }, null, 'lb').emptyWeight).toBe(25);
    });

  it('shows plates on a Smith machine once switched on, from 0 until its empty weight is entered', () => {
    const smith = { ...press, plates: 1 };
    expect(setupFor(smith, machine(), 'lb')).toMatchObject({ plates: true, emptyWeight: 0 });
    expect(setupFor(smith, machine({ empty_weight: 15, empty_unit: 'lb' }), 'lb').emptyWeight).toBe(15);
  });

  it('lets each machine of an exercise differ from it', () => {
    expect(setupFor(press, machine({ plates: 1, empty_weight: 35, empty_unit: 'lb' }), 'lb'))
      .toMatchObject({ plates: true, emptyWeight: 35 });
    expect(setupFor(press, machine(), 'lb').plates).toBe(false);
    expect(setupFor({ ...press, plates: 1 }, machine({ plates: 0 }), 'lb').plates).toBe(false);
  });

  it('takes the empty weight of the machine before that of the exercise, even 0', () => {
    const own = { ...press, plates: 1, bar_weight: 25, bar_unit: 'lb' as const };
    expect(setupFor(own, machine({ empty_weight: 40, empty_unit: 'lb' }), 'lb').emptyWeight).toBe(40);
    expect(setupFor(own, machine({ empty_weight: 0, empty_unit: 'kg' }), 'lb').emptyWeight).toBe(0);
    expect(setupFor(own, machine(), 'lb').emptyWeight).toBe(25);
  });

  it('converts the empty weight of a machine when its unit differs', () => {
    const empty = (unit: 'lb' | 'kg' | null) =>
      setupFor(press, machine({ unit: 'kg', plates: 1, empty_weight: 20, empty_unit: unit }), 'lb').emptyWeight;
    expect([empty('lb'), empty('kg'), empty(null)]).toEqual([9, 20, 20]);
  });
});
