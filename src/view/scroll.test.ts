import { describe, expect, it } from 'vitest';
import { scrollFor } from './scroll';

// Lines of 30 from 200 on, under a header of 50, with 20 after the last one.
const at = (line: number, lines: number, room: number) =>
  scrollFor({ top: 200 + line * 30, bottom: 230 + line * 30, end: 220 + lines * 30, header: 50, room });

describe('scrollFor', () => {
  it('stays at the top while everything fits', () => {
    expect(at(0, 3, 310)).toBe(0);
    expect(at(2, 3, 310)).toBe(0);
  });

  it('shows the line with the one after it', () => {
    expect(at(5, 12, 310)).toBe(200 + 7 * 30 - 310);
  });

  it('goes to the end for the last line', () => {
    expect(at(11, 12, 310)).toBe(220 + 12 * 30 - 310);
  });

  it('does not put the line under the header when there is little room', () => {
    expect(at(5, 12, 90)).toBe(200 + 5 * 30 - 50);
  });
});
