import { describe, expect, it } from 'vitest';
import { dayType } from './dayType';
import type { Muscle } from './types';

/** Each exercise as its main muscles and its sets, such as 'chest 4' or 'glutes+hamstrings 3'. */
const type = (...exercises: string[]) => dayType(exercises.map((text) => {
  const at = text.lastIndexOf(' ');
  return { primary: text.slice(0, at).split('+').filter(Boolean) as Muscle[], sets: Number(text.slice(at + 1)) };
}));

describe('dayType', () => {
  it.each([
    ['push', ['chest 4', 'shoulders 3', 'triceps 3']],
    ['pull', ['lats 4', 'middle back 3', 'biceps 3', 'forearms 1', 'traps 2']],
    ['legs', ['quadriceps 4', 'glutes+hamstrings 3', 'calves 3']],
    ['core', ['abdominals 3', 'abdominals 3', 'lower back 2']],
    ['arms', ['biceps 3', 'triceps 3', 'biceps 3']],
    ['upper', ['chest 4', 'shoulders 3', 'lats 4', 'biceps 3']],
    ['full', ['chest 4', 'lats 4', 'quadriceps 4']],
  ])('is %s', (expected, exercises) => {
    expect(type(...exercises)).toBe(expected);
  });

  it('needs 3 exercises', () => {
    expect(type('chest 10', 'triceps 10')).toBeNull();
    expect(type()).toBeNull();
  });

  it('needs 80 % of the sets', () => {
    expect(type('chest 4', 'triceps 4', 'abdominals 2')).toBe('push');
    expect(type('chest 4', 'triceps 3', 'abdominals 2')).toBeNull();
    // Some legs at the end of a push day.
    expect(type('chest 4', 'shoulders 4', 'triceps 4', 'calves 3')).toBe('push');
  });

  it('is arms only with both biceps and triceps, also with more of one', () => {
    expect(type('triceps 3', 'triceps 3', 'triceps 3')).toBe('push');
    expect(type('biceps 3', 'biceps 3', 'forearms 3')).toBe('pull');
    expect(type('biceps 5', 'biceps 5', 'triceps 2')).toBe('arms');
    expect(type('biceps 3', 'triceps 3', 'chest 3')).toBeNull();
  });

  it('is upper with 2 of push and 2 of pull, and nothing for the legs', () => {
    expect(type('chest 4', 'shoulders 4', 'lats 4')).toBeNull();
    expect(type('chest 4', 'shoulders 4', 'lats 4', 'biceps 4', 'abdominals 3')).toBe('upper');
    expect(type('chest 5', 'shoulders 5', 'lats 5', 'biceps 5', 'calves 1')).toBe('full');
  });

  it('is full body when none of the three has more than 60 % of the sets', () => {
    expect(type('chest 6', 'lats 2', 'quadriceps 2')).toBe('full');
    expect(type('chest 7', 'lats 2', 'quadriceps 2')).toBeNull();
    expect(type('chest 3', 'chest 3', 'quadriceps 4')).toBeNull();
  });

  it('counts an exercise for what most of its main muscles are in, and one without muscles for nothing', () => {
    expect(type('chest+lats 4', 'chest 4', 'triceps 4')).toBeNull();
    expect(type('glutes+hamstrings+lower back 4', 'quadriceps 4', 'calves 4')).toBe('legs');
    expect(type(' 4', 'chest 4', 'triceps 4')).toBeNull();
    // Half of it is for the legs, so this is not for the upper body only.
    expect(type('chest 4', 'shoulders 4', 'lats 4', 'biceps 4', 'quadriceps+shoulders 4')).toBeNull();
  });
});
