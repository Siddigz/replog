import { describe, expect, it } from 'vitest';
import type { Muscle } from './types';
import { usualSize } from './usual';
import type { PastSize } from './usual';

const of = (muscle: Muscle, count: number, sets = 3) => Array.from({ length: count }, (_, i) => ({ id: `${muscle}${i}`, primary: [muscle], sets }));
const one = (count: number, more: Partial<PastSize> = {}): PastSize => ({ exercises: of('chest', count), focus: null, isHome: false, ...more });
const any = { focus: null, isHome: false };

describe('the usual size of a workout', () => {
  it('is the median of the last ten', () => {
    expect(usualSize([one(6), one(5), one(6), one(2), one(7)], any)).toBe(6);
    expect(usualSize([...Array.from({ length: 10 }, () => one(5)), ...Array.from({ length: 30 }, () => one(9))], any)).toBe(5);
    // Rounded.
    expect(usualSize([one(5), one(6), one(6), one(5)], any)).toBe(6);
  });

  it('is not known from fewer than four', () => {
    expect(usualSize([one(6), one(6), one(6)], any)).toBeNull();
    expect(usualSize([], any)).toBeNull();
  });

  it('leaves out one with a single set', () => {
    const odd = { ...one(1), exercises: of('chest', 1, 1) };
    expect(usualSize([one(6), odd, one(6), odd, one(6)], any)).toBeNull();
    expect(usualSize([one(6), odd, odd, odd, odd, odd, one(6), one(6), one(6)], any)).toBe(6);
  });

  it('on a day for some muscles goes by those, chosen or clear from what was done', () => {
    const legs = { exercises: of('quadriceps', 4) };
    const past = [one(7), one(6, legs), one(7), one(6, { ...legs, focus: 'legs' }), one(7), one(6, legs), one(7), one(6, legs)];
    expect(usualSize(past, { focus: 'legs', isHome: false })).toBe(4);
    expect(usualSize(past, { focus: 'push', isHome: false })).toBe(7);
    // What was chosen goes before what was done.
    expect(usualSize(past.map((each) => ({ ...each, focus: 'push' })), { focus: 'legs', isHome: false })).toBe(6);
  });

  it('of a kind done fewer than four times goes by all', () => {
    expect(usualSize([one(7), one(7), one(7), one(7), one(3, { focus: 'pull' })], { focus: 'pull', isHome: false })).toBe(7);
  });

  it('keeps Home and the gyms apart', () => {
    const past = [one(6), one(2, { isHome: true }), one(6), one(2, { isHome: true }), one(6), one(2, { isHome: true }), one(6)];
    expect(usualSize(past, any)).toBe(6);
    expect(usualSize(past, { focus: null, isHome: true })).toBeNull();
    expect(usualSize([...past, one(2, { isHome: true })], { focus: null, isHome: true })).toBe(2);
  });
});
