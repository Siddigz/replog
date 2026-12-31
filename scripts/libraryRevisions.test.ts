import { expect, it } from 'vitest';
import { withRevisions } from './libraryRevisions.ts';

interface Row { id: string; name: string; kind: string; measure: string; common: number; revised?: number }

const press: Row = { id: 'press', name: 'Press', kind: 'machine', measure: 'reps', common: 1 };
const curl: Row = { id: 'curl', name: 'Curl', kind: 'dumbbell', measure: 'reps', common: 2 };

it('counts each correction of an exercise, so that phones that have the app take it', () => {
  expect(withRevisions([press, curl], [press, { ...curl, name: 'Biceps Curl' }])).toEqual([press, { ...curl, name: 'Biceps Curl', revised: 1 }]);
  expect(withRevisions([{ ...press, revised: 1 }], [{ ...press, name: 'Leg Press' }])).toEqual([{ ...press, name: 'Leg Press', revised: 2 }]);
});

it('keeps the count when nothing changed, and starts a new exercise without one', () => {
  expect(withRevisions([{ ...press, revised: 2 }], [press, curl])).toEqual([{ ...press, revised: 2 }, curl]);
});

it('refuses another kind or measure, which would put the sets done with it out of sight', () => {
  expect(() => withRevisions([press], [{ ...press, kind: 'barbell' }])).toThrow('press');
  expect(() => withRevisions([press], [{ ...press, measure: 'time' }])).toThrow('press');
});
