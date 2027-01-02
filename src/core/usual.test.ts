import { describe, expect, it } from 'vitest';
import type { Focus } from './next';
import type { Muscle } from './types';
import { usualSize } from './usual';
import type { PastSize } from './usual';

const of = (muscle: Muscle, count: number, sets = 3) => Array.from({ length: count }, (_, i) => ({ id: `${muscle}${i}`, primary: [muscle], sets }));
const one = (count: number, more: Partial<PastSize> = {}): PastSize => ({ exercises: of('chest', count), focus: null, isHome: false, ...more });
const any = { focus: null, isHome: false, today: [] };
const size = (...input: Parameters<typeof usualSize>) => usualSize(...input)?.size ?? null;

describe('the usual size of a workout', () => {
  it('is the median of the last ten', () => {
    expect(size([one(6), one(5), one(6), one(2), one(7)], any)).toBe(6);
    expect(size([...Array.from({ length: 10 }, () => one(5)), ...Array.from({ length: 30 }, () => one(9))], any)).toBe(5);
    // Rounded.
    expect(size([one(5), one(6), one(6), one(5)], any)).toBe(6);
  });

  it('is not known from fewer than four', () => {
    expect(size([one(6), one(6), one(6)], any)).toBeNull();
    expect(size([], any)).toBeNull();
  });

  it('leaves out one with a single set', () => {
    const odd = { ...one(1), exercises: of('chest', 1, 1) };
    expect(size([one(6), odd, one(6), odd, one(6)], any)).toBeNull();
    expect(size([one(6), odd, odd, odd, odd, odd, one(6), one(6), one(6)], any)).toBe(6);
  });

  it('on a day for some muscles goes by those, chosen or clear from what was done', () => {
    const legs = { exercises: of('quadriceps', 4) };
    const past = [one(7), one(6, legs), one(7), one(6, { ...legs, focus: 'legs' }), one(7), one(6, legs), one(7), one(6, legs)];
    expect(size(past, { focus: 'legs', isHome: false, today: [] })).toBe(4);
    expect(size(past, { focus: 'push', isHome: false, today: [] })).toBe(7);
    // What was chosen goes before what was done.
    expect(size(past.map((each) => ({ ...each, focus: 'push' })), { focus: 'legs', isHome: false, today: [] })).toBe(6);
  });

  it('of a kind done fewer than four times goes by all', () => {
    expect(size([one(7), one(7), one(7), one(7), one(3, { focus: 'pull' })], { focus: 'pull', isHome: false, today: [] })).toBe(7);
  });

  it('keeps Home and the gyms apart', () => {
    const past = [one(6), one(2, { isHome: true }), one(6), one(2, { isHome: true }), one(6), one(2, { isHome: true }), one(6)];
    expect(size(past, any)).toBe(6);
    expect(size(past, { focus: null, isHome: true, today: [] })).toBeNull();
    expect(size([...past, one(2, { isHome: true })], { focus: null, isHome: true, today: [] })).toBe(2);
  });
});

describe('the usual size of each kind of day', () => {
  const mixed = (...parts: [Muscle, number][]) => parts.flatMap(([muscle, count]) => of(muscle, count));
  const DAYS: Record<Focus, { usual: PastSize['exercises']; begun: PastSize['exercises'] }> = {
    push: { usual: mixed(['chest', 3], ['shoulders', 2], ['triceps', 2]), begun: mixed(['chest', 2], ['shoulders', 1]) },
    pull: { usual: mixed(['lats', 2], ['middle back', 1], ['biceps', 2]), begun: mixed(['lats', 2], ['biceps', 1]) },
    legs: { usual: mixed(['quadriceps', 2], ['hamstrings', 1], ['calves', 1]), begun: mixed(['quadriceps', 2], ['calves', 1]) },
    upper: { usual: mixed(['chest', 2], ['shoulders', 2], ['lats', 2], ['biceps', 2]), begun: mixed(['chest', 2], ['lats', 2]) },
    arms: { usual: mixed(['biceps', 3], ['triceps', 3]), begun: mixed(['biceps', 2], ['triceps', 1]) },
    core: { usual: mixed(['abdominals', 3]), begun: mixed(['abdominals', 3]) },
    full: { usual: mixed(['chest', 2], ['shoulders', 1], ['lats', 2], ['quadriceps', 3], ['biceps', 1]), begun: mixed(['chest', 1], ['lats', 1], ['quadriceps', 1]) },
  };
  const KINDS = Object.keys(DAYS) as Focus[];
  /** Nobody chose a kind for these, as for imported ones. */
  const past = Array.from({ length: 5 }, () => KINDS.map((kind) => ({ exercises: DAYS[kind].usual, focus: null, isHome: false }))).flat();

  it.each(KINDS)('%s, chosen, or clear from what was done today', (kind) => {
    const expected = { size: DAYS[kind].usual.length, kind };
    expect(usualSize(past, { focus: kind, isHome: false, today: [] })).toEqual(expected);
    expect(usualSize(past, { focus: null, isHome: false, today: DAYS[kind].begun })).toEqual(expected);
    expect(usualSize(past, { focus: null, isHome: false, today: DAYS[kind].begun.slice(0, 2) })!.kind).toBeNull();
    // What was chosen goes before what is done.
    expect(usualSize(past, { focus: kind, isHome: false, today: of('neck', 4) })).toEqual(expected);
  });

  it('follows a push day that turns into an upper body day', () => {
    const today = (...parts: [Muscle, number][]) => usualSize(past, { focus: null, isHome: false, today: mixed(...parts) })!.kind;
    expect(today(['chest', 2], ['shoulders', 1])).toBe('push');
    expect(today(['chest', 2], ['shoulders', 1], ['lats', 2])).toBe('upper');
    expect(today(['chest', 2], ['lats', 1], ['quadriceps', 2])).toBe('full');
  });

  it('does not change from one set of an exercise to the next', () => {
    const before = [...of('chest', 2), ...of('abdominals', 1), ...of('shoulders', 1)];
    const after = (sets: number) => usualSize(past, { focus: null, isHome: false, today: [...before, ...of('triceps', 1, sets)] });
    expect(after(1)).toEqual({ size: DAYS.push.usual.length, kind: 'push' });
    for (const sets of [2, 3, 6]) expect(after(sets)).toEqual(after(1));
  });

  it('names no kind when there are too few of it', () => {
    const few = past.filter(({ exercises }) => exercises !== DAYS.push.usual).concat({ exercises: DAYS.push.usual, focus: null, isHome: false });
    for (const input of [{ focus: 'push' as const, today: [] }, { focus: null, today: DAYS.push.begun }]) expect(usualSize(few, { ...input, isHome: false })!.kind).toBeNull();
  });
});
