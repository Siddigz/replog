import { describe, expect, it } from 'vitest';
import type { Muscle } from '../core/types';
import library from '../library/exercises.json';
import {
  GROUPS, MUSCLE_GROUPS, NOTHING, areasOf, choicesOf, groupButtons, groupToOpen, muscleButtons, mainMusclesOf, readGroupOrder, readWorks, takeOff, tapBody, tapGroup,
  tapMuscle, toggled, tapOnSheet,
} from './muscleGroups';
import type { MuscleGroup, Picked, Works } from './muscleGroups';
import { at, openTestStore } from './testStore';

const works = library.map((one) => new Set([...one.primary_muscles, ...one.secondary_muscles] as Muscle[]));
const groups = (picked: Picked, from: Works | null = works) => groupButtons(picked, from, GROUPS).filter(({ isHidden }) => !isHidden).map(({ text }) => text);
const muscles = (picked: Picked, from: Works | null = works) => muscleButtons(picked, from).filter(({ isHidden }) => !isHidden).map(({ muscle }) => muscle);
const tap = (...names: MuscleGroup[]) => names.reduce(tapGroup, NOTHING);

it('has every muscle in a group', () => {
  expect(MUSCLE_GROUPS).toEqual({
    Chest: ['chest'],
    Back: ['lats', 'middle back', 'lower back', 'traps'],
    Arms: ['biceps', 'triceps', 'forearms'],
    Shoulders: ['shoulders', 'neck'],
    Legs: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'abductors', 'adductors'],
    Core: ['abdominals', 'lower back'],
  });
  expect(new Set(Object.values(MUSCLE_GROUPS).flat()).size).toBe(17);
});

describe('a group', () => {
  it('is chosen and opened by a tap, and taken off by the next one', () => {
    const core = tap('Core');
    expect(core).toEqual({ choices: [{ group: 'Core', muscles: [] }], open: 'Core' });
    expect(areasOf(core)).toEqual(['Core']);
    expect(tapGroup(core, 'Core')).toEqual(NOTHING);
  });

  it('keeps its choice when another one opens, and is then taken off without closing that one', () => {
    const both = tapGroup(tapMuscle(tap('Arms'), 'triceps'), 'Shoulders');
    expect(both.open).toBe('Shoulders');
    expect(areasOf(both)).toEqual(['triceps', 'Shoulders']);
    expect(tapGroup(both, 'Arms')).toEqual(tap('Shoulders'));
  });

  it('of one muscle is that muscle, and has nothing to open', () => {
    expect(areasOf(tap('Chest'))).toEqual(['chest']);
    expect(tap('Chest').open).toBeNull();
    expect(tap('Arms', 'Chest').open).toBe('Arms');
  });

  it('is narrowed by its muscles, and is any of them again without', () => {
    const triceps = tapMuscle(tap('Arms'), 'triceps');
    expect(areasOf(triceps)).toEqual(['triceps']);
    expect(areasOf(tapMuscle(triceps, 'biceps'))).toEqual(['triceps', 'biceps']);
    expect(tapMuscle(triceps, 'triceps')).toEqual(tap('Arms'));
  });

  it('can be taken off twice without coming back', () => {
    const both = tap('Arms', 'Shoulders');
    expect(takeOff(takeOff(both, 'Arms'), 'Arms')).toEqual(tap('Shoulders'));
  });

  it('says what it was narrowed to once it is closed', () => {
    const triceps = tapMuscle(tap('Arms'), 'triceps');
    expect(groups(triceps)).toContain('Arms');
    expect(groups(tapGroup(triceps, 'Shoulders'))).toContain('Triceps');
    expect(groups(tapGroup(tapMuscle(triceps, 'forearms'), 'Shoulders'))).toContain('Arms (2)');
  });
});

it('gives a muscle in two groups once', () => {
  const both = tapMuscle(tapGroup(tapMuscle(tap('Back'), 'lower back'), 'Core'), 'lower back');
  expect(both.choices).toHaveLength(2);
  expect(areasOf(both)).toEqual(['lower back']);
});

describe('the body', () => {
  it('marks the group of the muscle without opening it, and a second tap takes it off', () => {
    const triceps = tapBody(NOTHING, 'triceps');
    expect(triceps).toEqual({ choices: [{ group: 'Arms', muscles: ['triceps'] }], open: null });
    expect(groups(triceps)).toContain('Triceps');
    expect(tapBody(triceps, 'triceps')).toEqual(NOTHING);
    expect(tapBody(tapBody(NOTHING, 'chest'), 'chest')).toEqual(NOTHING);
  });

  it('narrows a group that is chosen', () => {
    expect(tapBody(tap('Arms'), 'biceps')).toEqual(tapMuscle(tap('Arms'), 'biceps'));
    expect(areasOf(tapBody(tapBody(NOTHING, 'biceps'), 'forearms'))).toEqual(['biceps', 'forearms']);
  });

  it('counts the lower back for the group that is chosen, or else for the back', () => {
    expect(tapBody(NOTHING, 'lower back').choices[0].group).toBe('Back');
    expect(tapBody(tap('Core'), 'lower back').choices).toEqual([{ group: 'Core', muscles: ['lower back'] }]);
    const core = tapGroup(tapMuscle(tap('Core'), 'lower back'), 'Back');
    expect(areasOf(tapBody(core, 'lower back'))).toEqual(['Back']);
  });
});

it('takes a muscle off on the body in every group that has it', () => {
  const both = tapMuscle(tapGroup(tapMuscle(tap('Back'), 'lower back'), 'Core'), 'lower back');
  expect(tapBody(both, 'lower back')).toEqual(NOTHING);
  const lats = tapMuscle(tapMuscle(tapGroup(tapMuscle(tap('Core'), 'lower back'), 'Back'), 'lats'), 'lower back');
  expect(tapBody(lats, 'lower back')).toEqual({ choices: [{ group: 'Back', muscles: ['lats'] }], open: 'Back' });
});

describe('what cannot go together', () => {
  it('hides nothing without a choice', () => {
    expect(groups(NOTHING, [])).toEqual(GROUPS);
  });

  it('neck hides biceps, and they come back', () => {
    const neck = tapMuscle(tap('Shoulders'), 'neck');
    expect(groups(neck)).toEqual(['Shoulders']);
    expect(muscles(neck)).toEqual(['neck']);
    expect(groups(tapGroup(neck, 'Shoulders'))).toEqual(GROUPS);
  });

  it('chest hides the legs, and all arm muscles but the triceps', () => {
    expect(groups(tap('Chest'))).toEqual(['Chest', 'Back', 'Arms', 'Shoulders', 'Core']);
    expect(muscles(tap('Chest', 'Arms'))).toEqual(['triceps']);
  });

  it('goes by the exercises there are', () => {
    const own = [...works, new Set<Muscle>(['neck', 'biceps'])];
    const neck = tapMuscle(tap('Shoulders'), 'neck');
    expect(groups(neck, own)).toEqual(['Arms', 'Shoulders']);
    expect(muscles(tapGroup(neck, 'Arms'), own)).toEqual(['biceps']);
  });

  it('never hides what is chosen', () => {
    // The body still takes any muscle.
    const none = tapBody(tapMuscle(tap('Shoulders'), 'neck'), 'biceps');
    expect(groups(none)).toEqual(['Biceps', 'Shoulders']);
    expect(muscles(none)).toEqual(['neck']);
  });

  it('keeps every group in its place, and every muscle while its own group changes', () => {
    const places = (picked: Picked) => muscleButtons(picked, works).map(({ muscle }) => muscle);
    expect(groupButtons(tap('Chest'), works, GROUPS).map(({ group }) => group)).toEqual(GROUPS);
    let picked = tap('Legs');
    for (const muscle of ['abductors', 'glutes', 'abductors'] as const) {
      picked = tapMuscle(picked, muscle);
      expect(places(picked)).toEqual(MUSCLE_GROUPS.Legs);
    }
    // Those that another group rules out never had a place.
    expect(places(tap('Chest', 'Arms'))).toEqual(['triceps']);
  });
});

describe('on a sheet', () => {
  it('chooses a muscle and takes it off again, and two one after the other both count', () => {
    expect(toggled(toggled([], 'chest'), 'neck')).toEqual(['chest', 'neck']);
    expect(toggled(['chest', 'neck'], 'chest')).toEqual(['neck']);
  });

  it('marks the groups that have a chosen muscle and hides nothing', () => {
    const picked = { choices: choicesOf(['neck', 'biceps', 'triceps']), open: 'Legs' } as const;
    expect(groupButtons(picked, null, GROUPS).filter(({ isChosen }) => isChosen).map(({ text }) => text)).toEqual(['Arms (2)', 'Neck']);
    expect(groups(picked, null)).toHaveLength(6);
    expect(muscles(picked, null)).toEqual(MUSCLE_GROUPS.Legs);
    expect(muscleButtons({ choices: choicesOf(['calves']), open: 'Legs' }, null).filter(({ isChosen }) => isChosen)).toHaveLength(1);
  });

  it('a group only opens and closes, but the chest is one muscle', () => {
    expect(tapOnSheet(null, 'Legs')).toEqual({ open: 'Legs' });
    expect(tapOnSheet('Legs', 'Legs')).toEqual({ open: null });
    expect(tapOnSheet('Legs', 'Chest')).toEqual({ open: 'Legs', muscle: 'chest' });
  });

  it('starts with the muscles chosen in Find, and opens a group chosen whole', () => {
    const picked = tapGroup(tapMuscle(tap('Chest', 'Arms'), 'triceps'), 'Shoulders');
    expect(mainMusclesOf(picked)).toEqual(['chest', 'triceps']);
    expect(groupToOpen(picked)).toBe('Shoulders');
    expect(groupToOpen(tap('Chest'))).toBeNull();
  });
});

it('puts the groups used most first, by sets, and the rest in the usual order', async () => {
  const { store } = await openTestStore(at('2026-03-05 18:00'));
  const exercise = (id: string, primary: Muscle[], secondary: Muscle[] = []) => store.put('exercises', {
    id, name: id, kind: 'dumbbell', everywhere: 1, primary_muscles: JSON.stringify(primary), secondary_muscles: JSON.stringify(secondary),
  });
  const before = (await readWorks(store)).length;
  await exercise('raise', ['calves', 'glutes'], ['neck']);
  await exercise('sit', ['abdominals']);
  expect((await readWorks(store)).slice(before).length).toBe(2);
  expect(await readWorks(store)).toContainEqual(new Set(['calves', 'glutes', 'neck']));
  expect(await readGroupOrder(store)).toEqual(GROUPS);

  const time = at('2026-03-01 18:00');
  const workoutId = await store.put('workouts', { date: '2026-03-01', started_at: time, ended_at: time });
  const set = (exerciseId: string, position: number) => store.put('sets', {
    workout_id: workoutId, exercise_id: exerciseId, position, weight: 5, unit: 'lb', reps: 8, logged_at: time,
  });
  for (const [position, id] of ['sit', 'raise', 'sit'].entries()) await set(id, position);
  expect(await readGroupOrder(store)).toEqual(['Core', 'Legs', 'Chest', 'Back', 'Arms', 'Shoulders']);
});
