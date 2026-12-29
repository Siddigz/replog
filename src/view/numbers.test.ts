import { describe, expect, it } from 'vitest';
import { fitSize, formatNumber, parseNumber, stepBy } from './numbers';

describe('parseNumber', () => {
  it('reads whole numbers and decimals', () => {
    expect(parseNumber('185')).toBe(185);
    expect(parseNumber(' 82.5 ')).toBe(82.5);
    expect(parseNumber('0')).toBe(0);
  });

  it('takes a comma for a decimal point', () => {
    expect(parseNumber('82,5')).toBe(82.5);
  });

  it('accepts a number that is still being typed', () => {
    expect(parseNumber('82.')).toBe(82);
    expect(parseNumber(',5')).toBe(0.5);
  });

  it.each(['', ' ', '.', '-5', 'abc', '1.2.3', '1e3', '8 5', '100000', '10000', 'Infinity'])('refuses "%s"', (text) => {
    expect(parseNumber(text)).toBeNull();
  });
});

describe('parseNumber with limits', () => {
  it('refuses less than the lowest value', () => {
    expect(parseNumber('0', { min: 1 })).toBeNull();
    expect(parseNumber('1', { min: 1 })).toBe(1);
  });

  it('refuses part of a rep', () => {
    expect(parseNumber('7.5', { whole: true })).toBeNull();
    expect(parseNumber('7', { whole: true })).toBe(7);
  });
});

describe('stepBy', () => {
  it('goes up and down by the step', () => {
    expect(stepBy(185, 5, 0)).toBe(190);
    expect(stepBy(185, -5, 0)).toBe(180);
    expect(stepBy(82.5, 2.5, 0)).toBe(85);
  });

  it('stops at the lowest and highest value', () => {
    expect(stepBy(3, -5, 0)).toBe(0);
    expect(stepBy(1, -1, 1)).toBe(1);
    expect(stepBy(9998, 5, 0)).toBe(9999);
  });

  it('starts an empty number at one step up, or at the lowest value', () => {
    expect(stepBy(null, 5, 0)).toBe(5);
    expect(stepBy(null, -5, 0)).toBe(0);
    expect(stepBy(null, 1, 1)).toBe(1);
  });

  it('does not collect floating point errors', () => {
    expect(stepBy(0.2, 0.1, 0)).toBe(0.3);
  });
});

describe('formatNumber', () => {
  it('leaves out what is not needed', () => {
    expect(formatNumber(185)).toBe('185');
    expect(formatNumber(82.5)).toBe('82.5');
    expect(formatNumber(61.234969)).toBe('61.23');
  });
});

describe('fitSize', () => {
  it('keeps the wanted size when there is room', () => {
    expect(fitSize('185', 68, 149)).toBe(68);
  });

  it('gets smaller so that a long number fits', () => {
    const size = fitSize('1234.5', 88, 149);
    expect(size).toBeLessThan(60);
    expect(size).toBeGreaterThan(40);
  });

  it('keeps the wanted size when the room is not known yet', () => {
    expect(fitSize('1234.5', 68, 0)).toBe(68);
  });
});
