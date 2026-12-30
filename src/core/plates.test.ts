import { describe, expect, it } from 'vitest';
import { DEFAULT_PLATES, pairFor, platesPerSide } from './plates';

describe('platesPerSide', () => {
  it('uses one plate when one is enough', () => {
    expect(platesPerSide(135, 45, DEFAULT_PLATES.lb)).toEqual({ plates: [45], total: 135 });
  });

  it('lists the largest plate first', () => {
    expect(platesPerSide(145, 45, DEFAULT_PLATES.lb)).toEqual({ plates: [45, 5], total: 145 });
  });

  it('stays below a target the plates cannot reach', () => {
    expect(platesPerSide(137, 45, DEFAULT_PLATES.lb)).toEqual({ plates: [45], total: 135 });
  });

  it('finds the total that taking the biggest plate first would miss', () => {
    expect(platesPerSide(145, 45, [45, 25])).toEqual({ plates: [25, 25], total: 145 });
  });

  it('gives the bar alone for a target below it', () => {
    expect(platesPerSide(30, 45, DEFAULT_PLATES.lb)).toEqual({ plates: [], total: 45 });
  });

  it('works with kg plates', () => {
    expect(platesPerSide(62.5, 20, DEFAULT_PLATES.kg)).toEqual({ plates: [20, 1.25], total: 62.5 });
  });

  it('rounds down a target that is not a multiple of 0.25', () => {
    expect(platesPerSide(62.4, 20, DEFAULT_PLATES.kg)).toEqual({ plates: [20], total: 60 });
  });

  it('does not lose a plate to floating point error', () => {
    expect(platesPerSide(25.4, 15.4, DEFAULT_PLATES.kg)).toEqual({ plates: [5], total: 25.4 });
  });

  it('accepts unsorted plates without changing them', () => {
    const plates = [5, 45, 25];
    expect(platesPerSide(195, 45, plates)).toEqual({ plates: [45, 25, 5], total: 195 });
    expect(plates).toEqual([5, 45, 25]);
  });

  it.each([Infinity, -Infinity, NaN])('gives the bar alone for a target of %s', (target) => {
    expect(platesPerSide(target, 45, DEFAULT_PLATES.lb)).toEqual({ plates: [], total: 45 });
  });

  it('takes a target above 2000 as 2000', () => {
    expect(platesPerSide(1e9, 45, DEFAULT_PLATES.lb)).toEqual(platesPerSide(2000, 45, DEFAULT_PLATES.lb));
    expect(platesPerSide(2000, 45, DEFAULT_PLATES.lb).total).toBe(2000);
  });

  it('gives the bar alone when there are no plates', () => {
    expect(platesPerSide(135, 45, [])).toEqual({ plates: [], total: 45 });
  });
});

describe('pairFor', () => {
  it('is what the lightest plates add', () => {
    expect([pairFor('lb', 5), pairFor('lb', 10), pairFor('kg', 2.5)]).toEqual([5, 5, 2.5]);
  });

  it('is the step when that is smaller, as there must be smaller plates then', () => {
    expect([pairFor('lb', 2.5), pairFor('kg', 1)]).toEqual([2.5, 1]);
  });
});
