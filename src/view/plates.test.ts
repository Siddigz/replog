import { describe, expect, it } from 'vitest';
import { DEFAULT_PLATES } from '../core/plates';
import { colours } from '../ui/theme';
import { discRoom, discSize, eachSide, loadedPlates, weekPlates } from './plates';

/** How far apart two colours are in brightness, from 1 to 21, as WCAG defines it. */
function contrast(one: string, other: string): number {
  const [light, dark] = [one, other].map((hex) => {
    const [r, g, b] = [1, 3, 5]
      .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }).sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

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

describe('discRoom', () => {
  it('makes the plates smaller only where five of them and their names would touch', () => {
    expect([discRoom(384, 1), discRoom(412, 1.3)]).toEqual([1, 1]);
    const small = discRoom(360, 1.3);
    expect(small).toBeLessThan(1);
    // The widest name, four plates and the space between them, in the screen without its edges.
    expect(69 * 1.3 + 4 * 62 * small + 4 * 4).toBeLessThanOrEqual(360 - 32);
    expect(discRoom(360, 2)).toBe(small);
  });
});

describe('loadedPlates', () => {
  it('draws 45 and 25 with their weight', () => {
    expect(loadedPlates([45, 25], 'lb')).toMatchObject([
      { weight: 45, times: 1, colour: 'blue', height: 112 },
      { weight: 25, times: 1, colour: 'green', height: 84 },
    ]);
  });

  it.each(['lb', 'kg'] as const)('makes heavier %s plates larger, each with its own look', (unit) => {
    const plates = loadedPlates(DEFAULT_PLATES[unit], unit);
    const heights = plates.map((plate) => plate.height);
    expect(heights).toEqual([...heights].sort((a, b) => b - a));
    expect(new Set(plates.map((plate) => `${plate.colour} ${plate.height}`)).size).toBe(plates.length);
  });

  it.each(['lb', 'kg'] as const)('has a number that is easy to read on every %s plate', (unit) => {
    for (const { colour, ink } of loadedPlates(DEFAULT_PLATES[unit], unit)) {
      expect(contrast(ink, colours[colour]), colour).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('draws an unusual plate like the next lighter one, with its own weight', () => {
    const looks = (plates: number[]) => loadedPlates(plates, 'lb').map(({ weight, ...look }) => look);
    expect(looks([55, 30, 1])).toEqual(looks([45, 25, 2.5]));
    expect(loadedPlates([55, 30, 1], 'lb').map((plate) => plate.weight)).toEqual([55, 30, 1]);
  });

  it('draws two of the same one by one, and more as one', () => {
    const drawn = (plates: number[]) => loadedPlates(plates, 'lb').map(({ weight, times }) => [weight, times]);
    expect(drawn([45, 45, 10, 10])).toEqual([[45, 1], [45, 1], [10, 1], [10, 1]]);
    expect(drawn([45, 45, 45])).toEqual([[45, 3]]);
    expect(drawn([45, 45, 45, 45, 25, 2.5])).toEqual([[45, 4], [25, 1], [2.5, 1]]);
    expect(drawn([])).toEqual([]);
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
