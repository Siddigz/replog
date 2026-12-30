import { expect, it } from 'vitest';
import { permissionText, readEach } from './permissions';

it('reads the others when one check fails, at once or later', async () => {
  expect(await readEach({
    a: () => { throw new Error('no'); }, b: () => Promise.reject(new Error('no')), c: () => true, d: async () => 'off' as const,
  })).toEqual({ a: null, b: null, c: true, d: 'off' });
});

it('says what is allowed, what is switched off for the whole phone, and what is not known', () => {
  expect([true, false, 'off', null, undefined].map((state) => permissionText(state as never)))
    .toEqual(['Allowed', 'Not allowed', 'Off on this phone', 'Not known', undefined]);
});
