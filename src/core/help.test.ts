import { describe, expect, it } from 'vitest';
import library from '../library/exercises.json';
import { canHaveHelp } from './help';

describe('canHaveHelp', () => {
  it('is for pull-ups, chin-ups and dips, and for nothing else', () => {
    expect(library.filter(({ id }) => canHaveHelp(id)).map(({ name }) => name)).toEqual(['Pull-Up', 'Chin-Up', 'Dip', 'Neutral-Grip Pull-Up']);
    expect(library.filter(({ id }) => canHaveHelp(id)).every(({ kind, measure }) => kind === 'bodyweight' && measure === 'reps')).toBe(true);
    expect(canHaveHelp('id-1')).toBe(false);
  });
});
