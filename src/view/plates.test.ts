import { describe, expect, it } from 'vitest';
import { DEFAULT_PLATES } from '../core/plates';
import { discSize, eachSide, loadedPlates, weekPlates } from './plates';

describe('discSize', () => {
  it('has the sizes of the approved picture', () => {
    expect([9, 5, 4, 2, 0].map(discSize)).toEqual([62, 54, 50, 42, 32]);
  });

  it('never shrinks with more rest, and stops growing', () => {
    const sizes = Array.from({ length: 40 }, (_, days) => discSize(days));
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(sizes.at(-1)).toBe(62);
  });

  it('is largest for a group that was never trained', () => {
    expect(discSize(null)).toBe(62);
  });
});

describe('loadedPlates', () => {
  it('draws 45 and 25 as in the approved picture', () => {
    expect(loadedPlates([45, 25], 'lb')).toEqual([
      { colour: 'blue', height: 112, width: 28 },
      { colour: 'green', height: 84, width: 24 },
    ]);
  });

  it.each(['lb', 'kg'] as const)('makes heavier %s plates larger, each with its own look', (unit) => {
    const plates = loadedPlates(DEFAULT_PLATES[unit], unit);
    const heights = plates.map((plate) => plate.height);
    expect(heights).toEqual([...heights].sort((a, b) => b - a));
    expect(new Set(plates.map((plate) => `${plate.colour} ${plate.height}`)).size).toBe(plates.length);
  });

  it('draws an unusual plate like the next lighter one', () => {
    expect(loadedPlates([55, 30, 1], 'lb')).toEqual(loadedPlates([45, 25, 2.5], 'lb'));
  });
});

describe('eachSide', () => {
  it('lists the plates', () => {
    expect(eachSide([45, 25])).toBe('45 + 25');
    expect(eachSide([45, 45, 2.5])).toBe('45 + 45 + 2.5');
  });

  it('says when there are none', () => {
    expect(eachSide([])).toBe('No plates');
  });
});

describe('weekPlates', () => {
  it('fills the days done and leaves the rest of the goal open', () => {
    expect(weekPlates(['Mon'], 3)).toEqual(['Mon', null, null]);
    expect(weekPlates([], 2)).toEqual([null, null]);
  });

  it('shows every day when there are more than the goal', () => {
    expect(weekPlates(['Mon', 'Tue', 'Thu', 'Sat'], 3)).toEqual(['Mon', 'Tue', 'Thu', 'Sat']);
  });

  it('shortens the names when there are six or more plates', () => {
    expect(weekPlates(['Mon', 'Tue'], 7)).toEqual(['Mo', 'Tu', null, null, null, null, null]);
    expect(weekPlates(['Mon', 'Tue'], 5)).toEqual(['Mon', 'Tue', null, null, null]);
  });
});
