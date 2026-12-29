import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { expect, test } from 'vitest';
import library from './exercises.json';
import data from './pictures.json';

interface Picture {
  source?: string;
  drawing?: string;
  red?: number[][][];
}
interface Shown {
  start: string;
  end: string | null;
}

const pictures: Record<string, Picture> = data.pictures;
const shown: Record<string, Shown> = data.exercises;
const folder = new URL('../../assets/exercises/', import.meta.url);
const files = readdirSync(folder).filter((name) => name.endsWith('.webp')).sort();
const keysOf = ({ start, end }: Shown) => (end === null ? [start] : [start, end]);

/** Positions where the main muscle cannot be seen at all: it is behind an arm or on the far side of the body. */
const HIDDEN = [
  'barbell-dead-lifts-1-lower-back',
  'barbell-good-mornings-1-lower-back',
  'barbell-good-mornings-2-lower-back',
  'body-row-1',
  'body-row-2',
  'rear-deltoid-row-dumbbell-2',
];

test('every library exercise has a picture that exists', () => {
  expect(Object.keys(shown).sort()).toEqual(library.map(({ id }) => id).sort());
  for (const [id, exercise] of Object.entries(shown)) {
    for (const key of keysOf(exercise)) {
      expect(pictures[key], `${id}: ${key}`).toBeDefined();
      expect(existsSync(new URL(`${key}.webp`, folder)), `${id}: ${key}.webp`).toBe(true);
    }
  }
});

test('every picture file is used', () => {
  const used = [...new Set(Object.values(shown).flatMap(keysOf))].sort();
  expect(files).toEqual(used.map((key) => `${key}.webp`).sort());
  expect(Object.keys(pictures).sort()).toEqual(used);
});

test('all pictures together are under 8 MB', () => {
  const size = files.reduce((sum, name) => sum + statSync(new URL(name, folder)).size, 0);
  expect(size).toBeGreaterThan(0);
  expect(size).toBeLessThan(8 * 1024 * 1024);
});

test('every drawing from the source has a red area for each position', () => {
  const uncoloured = Object.keys(pictures).filter((key) => pictures[key].source && !pictures[key].red?.length);
  expect(uncoloured.sort()).toEqual(HIDDEN);
  for (const [key, { source, drawing, red }] of Object.entries(pictures)) {
    expect(Boolean(source) !== Boolean(drawing), `${key}: a source or a drawing of our own`).toBe(true);
    for (const area of red ?? []) expect(area.length, key).toBeGreaterThan(2);
  }
});

// The phone's bundler only takes files that are named in the code, and Node cannot load them, so this reads the text.
test('the app loads every picture and knows every exercise', () => {
  const code = readFileSync(new URL('../ui/pictures.ts', import.meta.url), 'utf8');
  const loaded = [...code.matchAll(/require\('\.\.\/\.\.\/assets\/exercises\/([^']+)'\)/g)].map((match) => match[1]);
  expect(loaded.sort()).toEqual(files);
  for (const { id } of library) expect(code, id).toContain(`'${id}': {`);
});
