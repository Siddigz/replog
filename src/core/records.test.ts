import { describe, expect, it } from 'vitest';
import { isHoldRecord, isRecord } from './records';

const set = (weight: number, reps: number) => ({ weight, reps });

describe('isRecord', () => {
  it('does not count the first time ever', () => {
    expect(isRecord([], set(100, 8))).toBe(false);
  });

  it('counts a heavier weight than everything before', () => {
    expect(isRecord([set(100, 8)], set(105, 1))).toBe(true);
  });

  it('counts more reps at the same weight', () => {
    expect(isRecord([set(100, 8)], set(100, 9))).toBe(true);
  });

  it('does not count a repeat of an earlier set', () => {
    expect(isRecord([set(100, 8)], set(100, 8))).toBe(false);
  });

  it('does not count when a heavier weight was done for more reps', () => {
    expect(isRecord([set(120, 10)], set(100, 9))).toBe(false);
  });

  it('counts more reps than any set at a heavier weight', () => {
    expect(isRecord([set(120, 5)], set(100, 9))).toBe(true);
  });

  it('never counts a set with 0 reps', () => {
    expect(isRecord([set(100, 8)], set(105, 0))).toBe(false);
  });
});

describe('isHoldRecord', () => {
  it('counts a longer hold than any before', () => {
    expect(isHoldRecord([60, 68], 80)).toBe(true);
  });

  it('does not count the first time ever', () => {
    expect(isHoldRecord([], 80)).toBe(false);
  });

  it('does not count a hold that only ties the longest', () => {
    expect(isHoldRecord([60, 80], 80)).toBe(false);
  });

  it('never counts a hold of 0 seconds', () => {
    expect(isHoldRecord([60], 0)).toBe(false);
  });
});
