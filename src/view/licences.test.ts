import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { OFL } from './licences';

it('shows the licence of the fonts as it is', () => {
  expect(OFL).toBe(readFileSync(new URL('../../assets/fonts/OFL.txt', import.meta.url), 'utf8'));
});
