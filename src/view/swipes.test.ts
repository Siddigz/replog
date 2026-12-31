import { describe, expect, it } from 'vitest';
import { asked, closed, isGoing, NONE_SWIPED, sideways, nextRows, swipe } from './swipes';
import type { Swipes } from './swipes';

const list = (ids: string) => [...ids].map((exerciseId) => ({ exerciseId }));
/** Such as "a (b) c", with those that are closing in brackets. */
const seen = (ids: string, swipes: Swipes): string =>
  nextRows(list(ids), swipes).map(({ exercise, isClosing }) => (isClosing ? `(${exercise.exerciseId})` : exercise.exerciseId)).join(' ');
const swiped = (...ids: string[]): Swipes => ids.reduce((swipes, id) => closed(swipe(swipes, id), id), NONE_SWIPED);

describe('what is swiped away', () => {
  it('is the first three until then', () => {
    expect(seen('abcdef', NONE_SWIPED)).toBe('a b c');
    expect(seen('ab', NONE_SWIPED)).toBe('a b');
  });

  it('makes room for the next one at the bottom, again and again', () => {
    expect(seen('abcdef', swiped('a'))).toBe('b c d');
    expect(seen('abcdef', swiped('b'))).toBe('a c d');
    expect(seen('abcdef', swiped('a', 'c', 'd'))).toBe('b e f');
    expect(seen('abcdef', swiped('a', 'c', 'd', 'b'))).toBe('e f');
    expect(seen('abc', swiped('c', 'b', 'a'))).toBe('');
  });

  it('stays in its place while it closes, with the next one there already', () => {
    const closing = swipe(NONE_SWIPED, 'b');
    expect(seen('abcdef', closing)).toBe('a (b) c d');
    expect(seen('abcdef', swipe(closing, 'a'))).toBe('(a) (b) c d e');
    expect(seen('abcdef', closed(swipe(closing, 'a'), 'b'))).toBe('(a) c d e');
  });

  it('counts once, also when told twice', () => {
    const once = swipe(NONE_SWIPED, 'a');
    expect(swipe(once, 'a')).toBe(once);
    const gone = swiped('a');
    expect(closed(gone, 'a')).toBe(gone);
    expect(closed(NONE_SWIPED, 'a')).toBe(NONE_SWIPED);
  });

  it('goes with what is suggested when that changes', () => {
    expect(seen('xbcdef', swiped('a', 'b'))).toBe('x c d');
    expect(seen('xcd', swipe(NONE_SWIPED, 'a'))).toBe('x c d');
  });

  it('has the next ones read ahead of time, a few at once', () => {
    const counts = Array.from({ length: 40 }, (_, i) => asked({ gone: Array.from({ length: i }, String), closing: [] }));
    // Three on screen and a few to spare.
    counts.forEach((count, i) => expect(count).toBeGreaterThanOrEqual(i + 3 + 4));
    expect(new Set(counts.slice(0, 13)).size).toBeLessThanOrEqual(2);
  });
});

describe('a swipe', () => {
  const start = { x: 200, screen: 360, dx: 12, dy: 2, touches: 1 };

  it('goes sideways, either way', () => {
    expect(sideways(start)).toBe('swipe');
    expect(sideways({ ...start, dx: -12 })).toBe('swipe');
    expect(sideways({ ...start, dx: 6 })).toBeNull();
    expect(sideways({ ...start, dx: 12, dy: 10 })).toBeNull();
    expect(sideways({ ...start, dx: 3, dy: -30 })).toBeNull();
  });

  it('has one finger', () => {
    expect(sideways({ ...start, touches: 2 })).toBeNull();
  });

  it('close to an edge, where going back begins, leaves the card alone and is no tap either', () => {
    expect(sideways({ ...start, x: 25 })).toBe('edge');
    expect(sideways({ ...start, x: 335, dx: -12 })).toBe('edge');
    expect(sideways({ ...start, x: 60 })).toBe('swipe');
    expect(sideways({ ...start, x: 25, dx: 6 })).toBeNull();
    expect(sideways({ ...start, x: 25, dx: 12, dy: 30 })).toBeNull();
  });

  it('takes the card away when it went far or was quick, and not when it turned back', () => {
    const end = { dx: 0, speed: 0, width: 320 };
    expect(isGoing({ ...end, dx: 60 })).toBe(false);
    expect(isGoing({ ...end, dx: 140 })).toBe(true);
    expect(isGoing({ ...end, dx: -140 })).toBe(true);
    expect(isGoing({ ...end, dx: 50, speed: 0.9 })).toBe(true);
    expect(isGoing({ ...end, dx: -50, speed: -0.9 })).toBe(true);
    expect(isGoing({ ...end, dx: 8, speed: 0.9 })).toBe(false);
    expect(isGoing({ ...end, dx: 140, speed: -0.9 })).toBe(false);
  });
});
