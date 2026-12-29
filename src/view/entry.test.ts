import { describe, expect, it } from 'vitest';
import { followValue, leave, show, startEntry, typeText } from './entry';
import type { Entry } from './entry';

const weight = { min: 0, whole: false } as const;
const reps = { min: 1, whole: true } as const;
/** Types texts one after the other, with a parent that keeps what it is sent. */
const type = (entry: Entry, limits: typeof weight | typeof reps, ...texts: string[]) =>
  texts.reduce((now, text) => followValue(typeText(now, text, limits), typeText(now, text, limits).sent), entry);

describe('typing a number', () => {
  it('sends the number with every key', () => {
    const entry = type(startEntry(185), weight, '8', '82', '82,', '82,5');
    expect(entry.sent).toBe(82.5);
    expect(show(entry, 82.5)).toBe('82,5');
  });

  it.each(['10000', '1.2.3', '-', '1e3', '.', '82.555', 'abc', ' '])('refuses "%s"', (text) => {
    const before = type(startEntry(100), weight, '185');
    expect(typeText(before, text, weight)).toBe(before);
  });

  it('refuses part of a rep and no reps', () => {
    const before = type(startEntry(7), reps, '8');
    expect(typeText(before, '8.', reps)).toBe(before);
    expect(typeText(before, '0', reps)).toBe(before);
    expect(typeText(before, '12', reps).sent).toBe(12);
  });

  it('goes back to the earlier number when the field is emptied', () => {
    const entry = type(startEntry(185), weight, '19', '190', '');
    expect(entry.sent).toBe(185);
    expect(show(entry, 185)).toBe('');
    expect(show(leave(entry), 185)).toBe('185');
  });

  it('goes back to nothing when there was no number', () => {
    const entry = type(startEntry(null), weight, '5', '');
    expect(entry.sent).toBeNull();
    expect(show(leave(entry), null)).toBe('');
  });
});

describe('a value that changes from outside', () => {
  it('replaces what was typed', () => {
    const typing = type(startEntry(185), weight, '19');
    const entry = followValue(typing, 200);
    expect(show(entry, 200)).toBe('200');
  });

  it('is what an emptied field goes back to', () => {
    const entry = followValue(type(startEntry(185), weight, '19'), 200);
    expect(typeText(entry, '', weight).sent).toBe(200);
  });

  it('can be empty', () => {
    expect(show(followValue(type(startEntry(185), weight, '19'), null), null)).toBe('');
  });

  it('leaves the typed text alone when it is the number that was sent', () => {
    const typing = typeText(startEntry(185), '82.', weight);
    expect(followValue(typing, 82)).toBe(typing);
  });
});

it('starts again from the last number after the field is left', () => {
  const entry = leave(type(startEntry(185), weight, '190'));
  expect(typeText(entry, '', weight).sent).toBe(190);
});
