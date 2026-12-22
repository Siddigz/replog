import { describe, expect, it } from 'vitest';
import { convert, roundToStep } from './units';

describe('convert', () => {
  it('converts kg to lb', () => {
    expect(convert(100, 'kg', 'lb')).toBeCloseTo(220.462, 3);
  });

  it('converts lb to kg', () => {
    expect(convert(45, 'lb', 'kg')).toBeCloseTo(20.412, 3);
  });

  it('leaves a value alone when the unit does not change', () => {
    expect(convert(45, 'lb', 'lb')).toBe(45);
  });
});

describe('roundToStep', () => {
  it('rounds to the nearest step', () => {
    expect(roundToStep(121.5, 5)).toBe(120);
    expect(roundToStep(41.3, 2.5)).toBe(42.5);
  });
});
