import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Kind, Measure, Muscle } from '../core/types';
import { FIRST_BY_HAND } from '../data/store';
import library from './exercises.json';
import version1 from './fixtures/version1.json';
import parts from './parts.json';
import picks from './picks.json';

const MUSCLES: Record<Muscle, true> = {
  abdominals: true, abductors: true, adductors: true, biceps: true, calves: true, chest: true,
  forearms: true, glutes: true, hamstrings: true, lats: true, 'lower back': true, 'middle back': true,
  neck: true, quadriceps: true, shoulders: true, traps: true, triceps: true,
};

/** What a workout is made of. */
const MAIN_MUSCLES: Muscle[] = ['chest', 'lats', 'middle back', 'quadriceps', 'hamstrings', 'glutes', 'shoulders', 'biceps', 'triceps', 'abdominals', 'calves'];

const KINDS: Record<Kind, true> = {
  barbell: true, dumbbell: true, bodyweight: true, machine: true, cable: true, other: true,
};
const MEASURES: Record<Measure, true> = { reps: true, time: true };

describe('exercise library', () => {
  it('gives every exercise a known kind and measure', () => {
    for (const e of library) {
      expect(Object.keys(KINDS), e.id).toContain(e.kind);
      expect(Object.keys(MEASURES), e.id).toContain(e.measure);
    }
  });

  it('has unique ids and names', () => {
    expect(new Set(library.map((e) => e.id)).size).toBe(library.length);
    expect(new Set(library.map((e) => e.name)).size).toBe(library.length);
  });

  it('has between 120 and 180 entries', () => {
    expect(library.length).toBeGreaterThanOrEqual(120);
    expect(library.length).toBeLessThanOrEqual(180);
  });

  it('is built from the picks, in their order', () => {
    expect(library.map((e) => e.id)).toEqual(picks.map((p) => (typeof p === 'string' ? p : p.id)));
    expect(library.map((e) => e.common)).toEqual(library.map((_, i) => i + 1));
  });

  it('counts the corrections of what version 1 had, which only then reach a phone that has the app', () => {
    const rows: { id: string; revised?: number }[] = library;
    for (const row of rows) {
      const { revised, ...rest } = row;
      if (revised === undefined) {
        const digest = createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 8);
        // Changed by hand? Make the change in picks.json and run scripts/build-library.ts, which counts it.
        expect((version1 as Record<string, string>)[row.id] ?? digest, row.id).toBe(digest);
      } else {
        // Any change by the owner is dated later than this.
        expect(Number.isInteger(revised) && revised > 0 && revised < FIRST_BY_HAND, row.id).toBe(true);
      }
    }
  });

  it('gives every exercise known muscles, with at least one primary', () => {
    for (const e of library) {
      expect(e.primary_muscles.length, e.id).toBeGreaterThan(0);
      for (const muscle of [...e.primary_muscles, ...e.secondary_muscles]) {
        expect(Object.keys(MUSCLES), e.id).toContain(muscle);
      }
    }
  });

  it('covers every muscle, and the main ones at least four times', () => {
    const count = (muscle: string) => library.filter((e) => e.primary_muscles.includes(muscle)).length;
    for (const muscle of Object.keys(MUSCLES)) expect(count(muscle), muscle).toBeGreaterThan(0);
    for (const muscle of MAIN_MUSCLES) expect(count(muscle), muscle).toBeGreaterThanOrEqual(4);
  });

  it('gives each exercise for the chest or the shoulders one part', () => {
    for (const muscle of ['chest', 'shoulders']) {
      const listed = Object.entries(parts).filter(([part]) => part.endsWith(muscle)).flatMap(([, ids]) => ids);
      expect(listed.sort()).toEqual(library.filter((e) => e.primary_muscles.includes(muscle)).map((e) => e.id).sort());
    }
  });

  it('has no stretching, cardio or assisted entries', () => {
    const unwanted = /stretch|treadmill|bicycl|elliptical|jogging|running|stair|rowing|skipping|assisted/i;
    expect(library.filter((e) => unwanted.test(`${e.id} ${e.name}`))).toEqual([]);
  });

  it('has everything everywhere except machine and cable exercises', () => {
    for (const e of library) {
      expect(e.everywhere, e.id).toBe(e.kind !== 'machine' && e.kind !== 'cable');
    }
  });

  it('gives exercises done with an EZ-bar 20 lb and any other the default bar', () => {
    const ezBar = ['EZ-Bar_Curl', 'EZ-Bar_Skullcrusher', 'Spider_Curl'];
    expect(library.map((e) => e.id)).toEqual(expect.arrayContaining(ezBar));
    for (const e of library) {
      expect([e.bar_weight, e.bar_unit], e.id).toEqual(ezBar.includes(e.id) ? [20, 'lb'] : [null, null]);
    }
  });

  it('has the back extension on a bench and on a machine', () => {
    const of = (id: string) => library.find((e) => e.id === id);
    expect(of('Hyperextensions_Back_Extensions')).toMatchObject({ name: 'Back Extension', kind: 'other' });
    expect(of('Machine_Back_Extension')).toMatchObject({
      name: 'Back Extension Machine', kind: 'machine', primary_muscles: ['lower back'], secondary_muscles: ['glutes', 'hamstrings'],
      image: null, everywhere: false,
    });
  });

  it('times the holds, dead hang among them', () => {
    expect(library.find((e) => e.id === 'Dead_Hang')?.measure).toBe('time');
    expect(library.find((e) => e.id === 'Plank')?.measure).toBe('time');
  });
});
