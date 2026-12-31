import { expect, it } from 'vitest';
import { strayRows, withRevisions } from './libraryRevisions.ts';
import type { Revisions } from './libraryRevisions.ts';

interface Row { id: string; name: string; kind: string; measure: string; common: number; revised?: number }

const press: Row = { id: 'press', name: 'Press', kind: 'machine', measure: 'reps', common: 1 };
const curl: Row = { id: 'curl', name: 'Curl', kind: 'dumbbell', measure: 'reps', common: 2 };
const both = withRevisions({}, [press, curl]);

/** Builds one list after the other. */
const build = (...lists: Row[][]) => lists.reduce((last, rows) => withRevisions(last.revisions, rows), { rows: [] as Row[], revisions: {} as Revisions });

it('counts each correction of an exercise, so that phones that have the app take it', () => {
  expect(both.rows).toEqual([press, curl]);
  const once = withRevisions(both.revisions, [press, { ...curl, name: 'Biceps Curl' }]);
  expect(once.rows).toEqual([press, { ...curl, name: 'Biceps Curl', revised: 1 }]);
  expect(withRevisions(once.revisions, [press, curl]).rows).toEqual([press, { ...curl, revised: 2 }]);
});

it('keeps the count when nothing changed, and starts a new exercise without one', () => {
  const changed = { ...press, name: 'Leg Press' };
  expect(build([press], [changed], [changed], [changed, curl]).rows).toEqual([{ ...changed, revised: 1 }, curl]);
});

it('goes on counting for an exercise that was taken out and is back', () => {
  const changed = { ...press, name: 'Leg Press' };
  expect(build([press], [changed], [curl], [changed]).rows).toEqual([{ ...changed, revised: 1 }]);
  expect(build([press], [changed], [curl], [{ ...press, name: 'Sled' }]).rows).toEqual([{ ...press, name: 'Sled', revised: 2 }]);
  expect(() => build([press], [curl], [{ ...press, kind: 'barbell' }])).toThrow('press');
});

it('refuses another kind or measure, which would put the sets done with it out of sight', () => {
  expect(() => withRevisions(both.revisions, [{ ...press, kind: 'barbell' }])).toThrow('press');
  expect(() => withRevisions(both.revisions, [{ ...press, measure: 'time' }])).toThrow('press');
});

it('finds what was changed by hand', () => {
  const { rows: [once], revisions } = build([press], [{ ...press, name: 'Leg Press' }]);
  expect(strayRows(revisions, [once])).toEqual([]);
  expect(strayRows(revisions, [{ ...once, name: 'Sled' }])).toEqual(['press']);
  expect(strayRows(revisions, [{ ...once, revised: 2 }])).toEqual(['press']);
  expect(strayRows(revisions, [press])).toEqual(['press']);
  // One that came later too, before it was built and after.
  expect(strayRows(revisions, [once, curl])).toEqual(['curl']);
  expect(strayRows(both.revisions, [press, { ...curl, common: 3 }])).toEqual(['curl']);
});
