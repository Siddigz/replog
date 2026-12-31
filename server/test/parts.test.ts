import { expect, it } from 'vitest';
import { inParts } from '../src/parts';
import { MAX_DATA, PAGE } from '../src/shared';
import { change } from './server';

// The local database takes longer values than D1 does, so only this test notices a part that is too long.
it('keeps every part under the 2 MB that D1 takes, and every change in order', () => {
  const longest = (letter: string, bytes: number) => (_: unknown, i: number) =>
    change('exercises', `${i}`, 1, { note: letter.repeat((MAX_DATA - 100) / bytes) });
  for (const changes of [
    Array.from({ length: PAGE }, longest('x', 1)),
    // Escaped twice, these take the most room.
    Array.from({ length: PAGE }, longest('"', 2)),
  ]) {
    const parts = inParts(changes);
    expect(Math.max(...parts.map((part) => Buffer.byteLength(part)))).toBeLessThan(2_000_000);
    expect(parts.flatMap((part) => JSON.parse(part) as unknown[]))
      .toEqual(changes.map(({ table, id, updated_at, deleted, data }) => [table, id, updated_at, deleted, data]));
  }
  expect(inParts([])).toEqual([]);
}, 60_000);                                      // much text, slow on a busy computer
