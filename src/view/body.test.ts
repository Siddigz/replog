import { describe, expect, it } from 'vitest';
import type { Muscle } from '../core/types';
import { BODY_WIDTH, SHAPES, middleOf, muscleAt } from './body';

const MUSCLES: Record<Muscle, true> = {
  abdominals: true, abductors: true, adductors: true, biceps: true, calves: true, chest: true, forearms: true,
  glutes: true, hamstrings: true, lats: true, 'lower back': true, 'middle back': true, neck: true,
  quadriceps: true, shoulders: true, traps: true, triceps: true,
};
const all = Object.keys(MUSCLES) as Muscle[];
const shapes = [...SHAPES.front.map((shape) => ({ ...shape, side: 0 })), ...SHAPES.back.map((shape) => ({ ...shape, side: 80 }))];

describe('the body', () => {
  it('has every muscle', () => {
    expect(new Set(shapes.flatMap((shape) => shape.muscle ?? []))).toEqual(new Set(all));
  });

  it.each(shapes.filter((shape) => shape.muscle))('gives $muscle when its middle is tapped, on both halves ($side)', ({ d, muscle, side }) => {
    const { x, y } = middleOf(d);
    expect(muscleAt(side + x, y)).toBe(muscle);
    expect(muscleAt(side + 80 - x, y)).toBe(muscle);
  });

  it('tells front from back', () => {
    expect(muscleAt(15, 57)).toBe('biceps');
    expect(muscleAt(95, 57)).toBe('triceps');
  });

  it('forgives a tap just beside a muscle', () => {
    expect(muscleAt(4, 85)).toBe('forearms');
    expect(muscleAt(40, 58)).not.toBeNull();
  });

  it('ignores a tap far from the body', () => {
    expect(muscleAt(3, 5)).toBeNull();
    expect(muscleAt(BODY_WIDTH / 2, 130)).toBeNull();
  });
});
