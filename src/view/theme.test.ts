import { expect, it } from 'vitest';
import { colours } from '../ui/theme';
import type { Colour } from '../ui/theme';

/** How far apart two colours are in brightness, from 1 to 21, as WCAG defines it. */
function contrast(one: Colour, other: Colour): number {
  const [light, dark] = [one, other].map((name) => {
    const [r, g, b] = [1, 3, 5]
      .map((at) => parseInt(colours[name].slice(at, at + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }).sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

it.each<[Colour, Colour]>([
  ['text', 'background'], ['text', 'card'], ['text', 'button'], ['background', 'text'],
  ['quiet', 'background'], ['quiet', 'card'], ['quiet', 'button'], ['onRed', 'red'], ['gold', 'card'],
])('%s is easy to read on %s', (ink, on) => {
  expect(contrast(ink, on)).toBeGreaterThanOrEqual(4.5);
});

// Only large, bold numbers stand on these.
it.each<Colour>(['darkGold', 'green', 'blue', 'purple'])('a large number is easy to read on a %s plate', (on) => {
  expect(contrast('onRed', on)).toBeGreaterThanOrEqual(3);
});
