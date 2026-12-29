import { expect, it } from 'vitest';
import { keepOpen } from './keepOpen';

it('opens each name once, also for calls at the same time', async () => {
  const opened: string[] = [];
  const open = keepOpen(async (name) => { opened.push(name); return { name }; });
  const [a, again, b] = await Promise.all([open('a'), open('a'), open('b')]);
  expect(again).toBe(a);
  expect(await open('a')).toBe(a);
  expect(b).not.toBe(a);
  expect(opened).toEqual(['a', 'b']);
});

it('tries again after a failure', async () => {
  let tries = 0;
  const open = keepOpen(async () => {
    if (++tries === 1) throw new Error('disk full');
    return tries;
  });
  await expect(open('a')).rejects.toThrow('disk full');
  expect(await open('a')).toBe(2);
});
