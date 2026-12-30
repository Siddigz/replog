import { describe, expect, it } from 'vitest';
import library from '../library/exercises.json';
import { dayType } from './dayType';
import type { Muscle } from './types';

/** Each exercise as its main muscles and its sets, such as 'chest 4' or 'glutes+hamstrings 3'. */
const type = (...exercises: string[]) => dayType(exercises.map((text) => {
  const at = text.lastIndexOf(' ');
  return { id: 'own', primary: text.slice(0, at).split('+').filter(Boolean) as Muscle[], sets: Number(text.slice(at + 1)) };
}));

const NAMED = {
  bench: 'Barbell_Bench_Press_-_Medium_Grip', incline: 'Incline_Dumbbell_Press', press: 'Dumbbell_Shoulder_Press', lateral: 'Side_Lateral_Raise',
  pushdown: 'Triceps_Pushdown', pulldown: 'Wide-Grip_Lat_Pulldown', row: 'Seated_Cable_Rows', facePull: 'Face_Pull', rearDelt: 'Cable_Rear_Delt_Fly',
  curl: 'Dumbbell_Bicep_Curl', squat: 'Barbell_Squat', deadlift: 'Barbell_Deadlift', legExtension: 'Leg_Extensions', legCurl: 'Lying_Leg_Curls', calves: 'Standing_Calf_Raises',
  backExtension: 'Hyperextensions_Back_Extensions', crunch: 'Crunches',
};
/** The sets of each, with the muscles they have in the library. */
const day = (sets: Partial<Record<keyof typeof NAMED, number>>) => dayType(Object.entries(sets).map(([name, count]) => {
  const id = NAMED[name as keyof typeof NAMED];
  return { id, primary: library.find((one) => one.id === id)!.primary_muscles as Muscle[], sets: count };
}));

describe('common days', () => {
  it.each<[string | null, Parameters<typeof day>[0]]>([
    ['pull', { pulldown: 3, row: 3, facePull: 3, rearDelt: 3, curl: 3 }],
    ['pull', { deadlift: 4, pulldown: 3, row: 3, facePull: 3, curl: 3 }],
    ['pull', { pulldown: 4, row: 4, facePull: 3, curl: 3 }],
    ['pull', { deadlift: 3, pulldown: 3, row: 3, curl: 3 }],
    ['pull', { pulldown: 4, row: 4, backExtension: 3, curl: 3 }],
    ['upper', { bench: 3, press: 3, pushdown: 3, pulldown: 3, row: 3, curl: 3, calves: 3 }],
    ['upper', { bench: 4, lateral: 3, pulldown: 4, curl: 3, calves: 1 }],
    [null, { bench: 3, press: 3, pulldown: 3, row: 3, calves: 3, crunch: 3 }],
    [null, { bench: 4, incline: 4, curl: 3, calves: 3 }],
    [null, { bench: 2, press: 2, pulldown: 2, row: 2, crunch: 10 }],
    ['full', { squat: 5, press: 5, deadlift: 1 }],
    ['push', { bench: 4, press: 3, pushdown: 3, facePull: 3 }],
    ['legs', { squat: 4, deadlift: 3, legExtension: 3 }],
    ['upper', { bench: 4, incline: 3, pulldown: 4, row: 3 }],
    ['arms', { curl: 4, pushdown: 4, rearDelt: 1 }],
    ['core', { crunch: 4, backExtension: 4, calves: 1 }],
    // Nothing here is a pull exercise of its own.
    [null, { deadlift: 4, backExtension: 4, legCurl: 2 }],
    [null, { deadlift: 5, backExtension: 3, calves: 2 }],
    [null, { deadlift: 4, backExtension: 3, facePull: 3 }],
  ])('%s: %o', (expected, sets) => {
    expect(day(sets)).toBe(expected);
  });
});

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

  it('is upper with 2 of push and 2 of pull, 80 % of the sets, and no quadriceps, hamstrings or glutes', () => {
    expect(type('chest 4', 'shoulders 4', 'lats 4')).toBeNull();
    expect(type('chest 4', 'shoulders 4', 'lats 4', 'biceps 4', 'abdominals 3')).toBe('upper');
    expect(type('chest 5', 'shoulders 5', 'lats 5', 'biceps 5', 'glutes 1')).toBe('full');
    expect(type('chest 4', 'shoulders 4', 'lats 4', 'biceps 4', 'abdominals 4')).toBe('upper');
    expect(type('chest 4', 'shoulders 4', 'lats 4', 'biceps 4', 'abdominals 5')).toBeNull();
  });

  it('is full body when none of the three has more than 60 % of the sets', () => {
    expect(type('chest 4', 'lats 4', 'calves 4')).toBeNull();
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
