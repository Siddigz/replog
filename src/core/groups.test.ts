import { describe, expect, it } from 'vitest';
import { FOCUS_MUSCLES, GROUP_MUSCLES, groupRest } from './groups';
import type { Group } from './groups';
import type { Candidate, DoneExercise } from './next';
import type { Muscle } from './types';

const exercise = (id: string, primary: Muscle[], secondary: Muscle[] = []): Candidate =>
  ({ id, name: id, primary, secondary, common: 1 });

const all = [
  exercise('squat', ['quadriceps'], ['calves']),
  exercise('calfRaise', ['calves']),
  exercise('press', ['shoulders']),
  exercise('curl', ['biceps']),
  exercise('pushdown', ['triceps']),
  exercise('row', ['middle back']),
  exercise('bench', ['chest'], ['triceps']),
];

const today = '2026-07-10';
const did = (exerciseId: string, date: string): DoneExercise => ({ exerciseId, date, sets: 3 });
const daysOf = (done: DoneExercise[], group: Group): number | null =>
  groupRest(all, done, today).find((rest) => rest.group === group)!.days;

describe('groupRest', () => {
  it('lists every group with its muscles, in the tie order when nothing was trained', () => {
    const rests = groupRest(all, [], today);
    expect(rests.map((rest) => rest.group)).toEqual(['Legs', 'Shoulders', 'Arms', 'Back', 'Chest']);
    expect(rests[2]).toEqual(
      { group: 'Arms', days: null, muscles: [{ muscle: 'biceps', days: null }, { muscle: 'triceps', days: null }] });
  });

  it('legs trained yesterday is 1 even if calves never were', () => {
    const [legs] = groupRest(all, [did('squat', '2026-07-09')], today).filter((rest) => rest.group === 'Legs');
    expect(legs.days).toBe(1);
    expect(legs.muscles).toEqual([
      { muscle: 'quadriceps', days: 1 }, { muscle: 'hamstrings', days: null },
      { muscle: 'glutes', days: null }, { muscle: 'calves', days: null },
    ]);
  });

  it('takes the most recently trained muscle of a group, whichever is listed first', () => {
    expect(daysOf([did('squat', '2026-07-01'), did('calfRaise', '2026-07-08')], 'Legs')).toBe(2);
  });

  it('arms shows the longer rested of biceps and triceps', () => {
    expect(daysOf([did('curl', '2026-07-09'), did('pushdown', '2026-07-04')], 'Arms')).toBe(6);
    expect(daysOf([did('curl', '2026-07-04'), did('pushdown', '2026-07-09')], 'Arms')).toBe(6);
    expect(daysOf([did('curl', '2026-07-09')], 'Arms')).toBeNull();
  });

  it('counts a muscle only when it was a primary muscle', () => {
    expect(daysOf([did('bench', '2026-07-09')], 'Arms')).toBeNull();
  });

  it('never trained is null and first', () => {
    const done = [did('squat', '2026-07-01'), did('press', '2026-07-05'), did('row', '2026-07-05'),
      did('bench', '2026-07-09')];
    expect(groupRest(all, done, today).map((rest) => [rest.group, rest.days])).toEqual(
      [['Arms', null], ['Legs', 9], ['Shoulders', 5], ['Back', 5], ['Chest', 1]]);
  });

  it('counts a workout dated after today as today', () => {
    expect(daysOf([did('bench', '2026-07-11')], 'Chest')).toBe(0);
  });
});

describe('muscle lists', () => {
  it('has the muscles of each group and focus', () => {
    expect(GROUP_MUSCLES).toEqual({
      Legs: ['quadriceps', 'hamstrings', 'glutes', 'calves'],
      Shoulders: ['shoulders'],
      Arms: ['biceps', 'triceps'],
      Back: ['lats', 'middle back'],
      Chest: ['chest'],
    });
    const push = ['chest', 'shoulders', 'triceps'];
    const pull = ['lats', 'middle back', 'biceps', 'traps', 'forearms'];
    expect(FOCUS_MUSCLES).toEqual({
      push,
      pull,
      legs: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'abductors', 'adductors'],
      upper: [...push, ...pull],
      arms: ['biceps', 'triceps', 'forearms'],
      core: ['abdominals', 'lower back'],
      full: ['chest', 'lats', 'quadriceps', 'shoulders', 'hamstrings', 'middle back', 'triceps', 'biceps',
        'glutes', 'calves', 'abdominals'],
    });
  });
});
