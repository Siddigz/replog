import { expect, test } from 'vitest';
import { listCrop } from './build-pictures';

const standing = { left: 100, top: 50, width: 300, height: 900 };

test('a tall drawing keeps its full width and half of its height, around the red', () => {
  expect(listCrop(standing, [[[200, 450], [260, 450], [230, 550]]])).toEqual({ left: 100, top: 275, width: 300, height: 450 });
});

test('the crop stays inside the drawing', () => {
  expect(listCrop(standing, [[[200, 80], [260, 80], [230, 120]]])).toMatchObject({ top: 50, height: 450 });
  expect(listCrop(standing, [[[200, 900], [260, 900], [230, 940]]])).toMatchObject({ top: 500, height: 450 });
});

test('a wider drawing loses no more than makes it larger in a list', () => {
  const bounds = { left: 0, top: 0, width: 602, height: 900 };
  expect(listCrop(bounds, [[[300, 200], [320, 200], [310, 260]]])).toEqual({ left: 0, top: 0, width: 602, height: 518 });
});

test('a wide drawing, and one without red, stay whole', () => {
  const wide = { left: 10, top: 20, width: 900, height: 700 };
  expect(listCrop(wide, [[[200, 450], [260, 450], [230, 550]]])).toEqual(wide);
  expect(listCrop(standing, [])).toEqual(standing);
});
