import { expect, it } from 'vitest';
import { scrollToShow } from './chips';

const row = { offset: 100, room: 300 };        // shows 100 to 400

it.each([
  ['stays for one in sight', { x: 150, width: 80 }, null],
  ['stays for one that just fits', { x: 120, width: 260 }, null],
  ['goes right for one past the end', { x: 390, width: 80 }, 190],
  ['goes left for one before the start', { x: 90, width: 80 }, 70],
  ['never goes before the start of the row', { x: 10, width: 80 }, 0],
  ['shows the start of one that is too wide', { x: 200, width: 500 }, 180],
])('%s', (_, chip, expected) => {
  expect(scrollToShow(chip, row, 20)).toBe(expected);
});
