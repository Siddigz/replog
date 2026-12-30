import { expect, it } from 'vitest';
import { noticeState, permissionText, readEach } from './permissions';

it('reads the others when one check fails, at once or later', async () => {
  expect(await readEach({
    a: () => { throw new Error('no'); }, b: () => Promise.reject(new Error('no')), c: () => true, d: async () => 'off' as const,
  })).toEqual({ a: null, b: null, c: true, d: 'off' });
});

it('says what is allowed, what is switched off for the whole phone, and what is not known', () => {
  expect([true, false, 'off', null, undefined].map((state) => permissionText(state as never)))
    .toEqual(['Allowed', 'Not allowed', 'Off on this phone', 'Not known', undefined]);
});

it('says when only the rest or only the reminders are switched off', () => {
  const text = (isAllowed: boolean, silenced: string[]) => permissionText(noticeState(isAllowed, silenced));
  expect(text(true, [])).toBe('Allowed');
  expect(text(true, ['rest'])).toBe('Rest timer off');
  expect(text(true, ['reminders'])).toBe('Reminders off');
  expect(text(true, ['rest', 'reminders'])).toBe('Not allowed');
  expect(text(false, ['rest'])).toBe('Not allowed');
  // A kind of another part of Android, or an old one.
  expect(text(true, ['other'])).toBe('Allowed');
});
