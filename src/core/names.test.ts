import { expect, it } from 'vitest';
import library from '../library/exercises.json';
import { byName, repLogName } from './names';

it('sorts exactly as comparing in English does', () => {
  const names = [...library.map(({ name }) => name), '', 'a', 'A', 'á', 'Press 10', 'Press 2', 'press-2', 'Zed', 'éclair', '2nd', 'Ärm'];
  for (const a of names) for (const b of names) expect(Math.sign(byName(a, b))).toBe(Math.sign(a.localeCompare(b, 'en')));
});

it('knows what RepLog calls an exercise that came with it, and no other one', () => {
  expect(repLogName('Leg_Press')).toBe('Leg Press');
  expect(repLogName('mine')).toBeNull();
});
