import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { expect, test } from 'vitest';
import library from './exercises.json';
import data from './pictures.json';

interface Picture {
  source?: string;
  drawing?: string;
  red?: number[][][];
  crop?: string | number[];              // 'whole', or left, top, width and height
}
interface Shown {
  start: string;
  end: string | null;
  list?: string;                        // 'end' where small pictures show the end position
}

const pictures: Record<string, Picture> = data.pictures;
const shown: Record<string, Shown> = data.exercises;
const folder = new URL('../../assets/exercises/', import.meta.url);
const files = readdirSync(folder).filter((name) => name.endsWith('.webp')).sort();
const listed = ({ start, end, list }: Shown) => `${list === 'end' ? end : start}-list`;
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
    expect(existsSync(new URL(`${listed(exercise)}.webp`, folder)), `${id}: its picture for lists`).toBe(true);
  }
});

test('every picture file is used', () => {
  const used = [...new Set(Object.values(shown).flatMap(keysOf))].sort();
  const inLists = new Set(Object.values(shown).map(listed));
  expect(files).toEqual([...used, ...inLists].map((key) => `${key}.webp`).sort());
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

test('a crop chosen by hand lies inside its drawing, and lists use it', () => {
  const inLists = new Set(Object.values(shown).map(listed));
  for (const [key, { crop }] of Object.entries(pictures)) {
    if (!crop) continue;
    expect(inLists, key).toContain(`${key}-list`);
    if (typeof crop === 'string') {
      expect(crop, key).toBe('whole');
      continue;
    }
    const [x, y, width, height] = crop;
    expect(Math.min(x, y, width, height), key).toBeGreaterThanOrEqual(0);
    expect(Math.max(x + width, y + height), key).toBeLessThanOrEqual(1000);
  }
});

test('small pictures show the start, or an end position that exists', () => {
  const special = Object.entries(shown).filter(([, exercise]) => 'list' in exercise);
  for (const [id, { end, list }] of special) {
    expect(list, id).toBe('end');
    expect(end, id).not.toBeNull();
  }
  expect(shown.Side_Lateral_Raise.list).toBe('end');
  expect(shown['Barbell_Bench_Press_-_Medium_Grip'].list).toBeUndefined();
});

// The phone's bundler only takes files that are named in the code, and Node cannot load them, so these read the text.
const code = readFileSync(new URL('../ui/pictures.ts', import.meta.url), 'utf8');

test('the app loads every picture', () => {
  const loaded = [...code.matchAll(/'([^']+)': require\('\.\.\/\.\.\/assets\/exercises\/([^']+)\.webp'\)/g)];
  for (const [, key, file] of loaded) expect(key).toBe(file);
  expect(loaded.map(([, , file]) => `${file}.webp`).sort()).toEqual(files);
});

test('the app shows the same start, end and list pictures as pictures.json', () => {
  const lines = code.split('\n').filter((line) => line.includes('{ start: \''));
  expect(lines).toEqual(Object.entries(shown).map(([id, { start, end, list }]) =>
    `  '${id}': { start: '${start}', end: ${end === null ? null : `'${end}'`}, list: '${listed({ start, end, list })}' },`));
  expect(code).toContain('list: files[picture.list]');
});
