import { describe, expect, it } from 'vitest';
import { closeStale, isNewArrival, nearestGym } from './visits';

const H = 3_600_000;

// Invented coordinates. 0.001 degrees of latitude is about 111 m.
const gyms = [
  { id: 'a', place: { lat: 10, lon: 20 } },
  { id: 'b', place: { lat: 10.002, lon: 20 } },
  { id: 'c', place: null },
];
const one = [{ id: 'a', place: { lat: 10, lon: 20 } }];

describe('nearestGym', () => {
  it('is the gym in range', () => {
    expect(nearestGym({ lat: 10.0005, lon: 20 }, gyms)).toBe('a');
  });

  it('is the closer of two gyms in range', () => {
    expect(nearestGym({ lat: 10.0015, lon: 20 }, gyms)).toBe('b');
  });

  it('is null when no gym is in range', () => {
    expect(nearestGym({ lat: 10.01, lon: 20 }, gyms)).toBeNull();
    expect(nearestGym({ lat: 10, lon: 20 }, [])).toBeNull();
  });

  it('reaches 200 m by default', () => {
    expect(nearestGym({ lat: 10.00179, lon: 20 }, one)).toBe('a');   // about 199 m
    expect(nearestGym({ lat: 10.00181, lon: 20 }, one)).toBeNull();  // about 201 m
  });

  it('uses the radius given', () => {
    expect(nearestGym({ lat: 10.0005, lon: 20 }, one, 60)).toBe('a');   // about 56 m
    expect(nearestGym({ lat: 10.0005, lon: 20 }, one, 50)).toBeNull();
  });

  it('counts a gym exactly at the radius', () => {
    expect(nearestGym({ lat: 10, lon: 20 }, one, 0)).toBe('a');
  });

  it('measures longitude by the distance on the ground', () => {
    const north = [{ id: 'n', place: { lat: 60, lon: 20 } }];
    expect(nearestGym({ lat: 60, lon: 20.003 }, north)).toBe('n');   // about 167 m
    expect(nearestGym({ lat: 60, lon: 20.004 }, north)).toBeNull();  // about 222 m
  });

  it('works across the 180 degree meridian', () => {
    const east = [{ id: 'e', place: { lat: 0, lon: -179.9995 } }];
    expect(nearestGym({ lat: 0, lon: 179.9995 }, east)).toBe('e');   // about 111 m
    expect(nearestGym({ lat: 0, lon: 179.998 }, east)).toBeNull();   // about 278 m
  });

  it('ignores gyms with no place', () => {
    const unplaced = [{ id: 'c', place: null }];
    expect(nearestGym({ lat: 0, lon: 0 }, unplaced)).toBeNull();
    expect(nearestGym({ lat: 10, lon: 20 }, [...unplaced, ...one])).toBe('a');
  });

  it('gives a tie to the first gym in the list', () => {
    const place = { lat: 10, lon: 20 };
    expect(nearestGym(place, [{ id: 'x', place }, { id: 'y', place }])).toBe('x');
    expect(nearestGym(place, [{ id: 'y', place }, { id: 'x', place }])).toBe('y');
  });

  it('does not change its input', () => {
    const frozen = Object.freeze([...gyms].reverse()) as typeof gyms;
    expect(nearestGym(Object.freeze({ lat: 10.0005, lon: 20 }), frozen)).toBe('a');
  });
});

describe('isNewArrival', () => {
  const last = Object.freeze({ gymId: 'a', at: 10 * H });

  it('is true with no earlier arrival', () => {
    expect(isNewArrival(null, 'a', 0)).toBe(true);
  });

  it('is true at the same gym from 3 hours on', () => {
    expect(isNewArrival(last, 'a', 13 * H - 1)).toBe(false);
    expect(isNewArrival(last, 'a', 13 * H)).toBe(true);
    expect(isNewArrival(last, 'a', 13 * H + 1)).toBe(true);
  });

  it('is always true at a different gym', () => {
    expect(isNewArrival(last, 'b', 10 * H)).toBe(true);
    expect(isNewArrival(last, 'b', 11 * H)).toBe(true);
    expect(isNewArrival(last, 'b', 9 * H)).toBe(true);
  });

  it('is false at the same gym when the clock has gone back', () => {
    expect(isNewArrival(last, 'a', 9 * H)).toBe(false);
    expect(isNewArrival(last, 'a', 0)).toBe(false);
  });
});

describe('closeStale', () => {
  const lifted = Object.freeze({ startedAt: 10 * H, lastSetAt: 11 * H });
  const empty = Object.freeze({ startedAt: 10 * H, lastSetAt: null });

  it('closes 2 hours after the last set, ending at that set', () => {
    expect(closeStale(lifted, 12 * H)).toBeNull();
    expect(closeStale(lifted, 13 * H - 1)).toBeNull();
    expect(closeStale(lifted, 13 * H)).toEqual({ endedAt: 11 * H, empty: false });
    expect(closeStale(lifted, 13 * H + 1)).toEqual({ endedAt: 11 * H, empty: false });
  });

  it('closes a workout with no sets 2 hours after the start, ending at the start', () => {
    expect(closeStale(empty, 12 * H - 1)).toBeNull();
    expect(closeStale(empty, 12 * H)).toEqual({ endedAt: 10 * H, empty: true });
  });

  it('stays open when the clock has gone back', () => {
    expect(closeStale(lifted, 8 * H)).toBeNull();
    expect(closeStale(empty, 7 * H)).toBeNull();
  });
});
