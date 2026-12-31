import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../data/db';
import { ChoiceError, NotFitnotesError } from '../data/fitnotes';
import { BadBackupError } from '../data/transfer';
import { Refused } from './refused';
import { SCREENS, SHEETS, lineOf, reportOf, screenOf, watchDb } from './trace';
import type { Happening } from './trace';
import { ZONE, at } from './testStore';

const lines = (): { note(what: Happening): void; said: string[] } => {
  const said: string[] = [];
  return { said, note: (what) => { said.push(lineOf(what)); } };
};

describe('a line', () => {
  it('says what happened', () => {
    expect(lineOf({ what: 'screen', name: 'exercise/[id]' })).toBe('screen exercise/[id]');
    expect(lineOf({ what: 'sheet', name: 'exercise settings', step: 'closing by back' })).toBe('sheet exercise settings closing by back');
    expect(lineOf({ what: 'tap', on: 'nothing' })).toBe('tap reached nothing');
    expect(lineOf({ what: 'tap', on: 'catcher' })).toBe('tap held back, too soon after a change');
    expect(lineOf({ what: 'saving', step: 'slow', ms: 1234 })).toBe('saving took 1.2 s');
    expect(lineOf({ what: 'saving', step: 'waits', ms: 5000 })).toBe('saving still goes on after 5.0 s');
  });

  it('words a refusal as one, since nothing failed', () => {
    const refused = (error: Error) => lineOf({ what: 'saving', step: 'failed', error });
    expect(refused(new Refused('You already have a gym called Gym Quux'))).toBe('saving refused: Refused');
    expect(refused(new ChoiceError('No choice for "Zorblax Press".'))).toBe('saving refused: ChoiceError');
    expect(refused(new BadBackupError('This backup is damaged.'))).toBe('saving refused: BadBackupError');
    expect(refused(new NotFitnotesError('This file is damaged and cannot be read.'))).toBe('saving refused: NotFitnotesError');
    expect(lineOf({ what: 'error', where: 'reading', error: new Refused('Gym Quux') })).toMatch(/^error in reading: Refused( at|$)/);
  });

  it('names the kind and the place of an error', () => {
    const error = new TypeError('x');
    error.stack = 'TypeError: x\n    at anonymous (address at index.android.bundle:1:204512)\n    at b (address at index.android.bundle:1:99)';
    expect(lineOf({ what: 'error', where: 'app', error })).toBe('error in the app: TypeError at 1:204512 1:99');
    expect(lineOf({ what: 'saving', step: 'failed', error: new Error('Error code 13: database or disk is full') })).toBe('saving failed: Error 13');
    expect(lineOf({ what: 'error', where: 'reading', error: 'a text' })).toBe('error in reading: other');
  });
});

describe('nothing personal', () => {
  const SECRETS = ['Zorblax Press', 'Gym Quux', '137.5', 'my sore knee', '45.4215', 'k3y-f00dcafe'];
  const all = SECRETS.join(' ');

  it('gets in with an error', () => {
    const error = new Error(`Error code 19: ${all}`);
    error.name = SECRETS[0];
    error.stack = `Error: ${all}\n at ${all} (${all}/index.android.bundle:1:77)\n at (http://${SECRETS[4]}:80:81)`;
    for (const where of ['app', 'screen', 'reading'] as const) expect(lineOf({ what: 'error', where, error })).toBe(`error in ${where === 'app' ? 'the app' : where === 'screen' ? 'a screen' : 'reading'}: other 19 at 1:77`);
    for (const secret of SECRETS) expect(lineOf({ what: 'error', where: 'app', error: secret })).toBe('error in the app: other');
  });

  it('gets in with a name that is not on the list, or a number that is none', () => {
    for (const secret of [...SECRETS, all]) {
      const made = [
        { what: 'screen', name: secret }, { what: 'sheet', name: secret, step: secret }, { what: 'tap', on: secret },
        { what: 'saving', step: secret, ms: secret }, { what: 'saving', step: 'slow', ms: secret }, { what: 'error', where: secret, error: { name: secret, message: secret, stack: secret } },
        { what: secret, name: secret },
      ] as unknown as Happening[];
      const text = made.map(lineOf).join('\n');
      for (const one of SECRETS) expect(text).not.toContain(one);
    }
  });

  it('gets in with the address of a screen', () => {
    expect(screenOf(['exercise', '[id]'])).toBe('exercise/[id]');
    expect(screenOf([])).toBe('home');
    expect(screenOf(['exercise', 'zorblax-press'])).toBe('other');
  });

  it('is in the names of the lists', () => {
    for (const name of [...SCREENS, ...SHEETS]) expect(name).toMatch(/^[a-z+][a-z /[\]+-]*$/);
  });
});

describe('watching what is saved', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
  const db = (ms: number, error?: Error): Db => {
    const own: Db = {
      run: async () => { await wait(ms); if (error) throw error; }, all: async () => { await wait(ms); if (error) throw error; return []; },
      transaction: async (work) => { await wait(ms); if (error) throw error; return work(own); },
    };
    return own;
  };
  const now = () => Date.now();

  it('says nothing when all goes well', async () => {
    const { note, said } = lines();
    const watched = watchDb(db(900), note, now);
    const done = Promise.all([watched.run('x'), watched.all('x'), watched.transaction(async () => 5)]);
    await vi.runAllTimersAsync();
    expect((await done)[2]).toBe(5);
    expect(said).toEqual([]);
  });

  it('says when saving is slow, still going on, or failed, and passes the failure on', async () => {
    const slow = lines();
    const saved = watchDb(db(2000), slow.note, now).run('INSERT', ['Zorblax Press']);
    await vi.runAllTimersAsync();
    await saved;
    expect(slow.said).toEqual(['saving took 2.0 s']);

    const long = lines();
    void watchDb(db(60_000), long.note, now).transaction(async () => {});
    await vi.advanceTimersByTimeAsync(20_000);
    expect(long.said).toEqual(['saving still goes on after 5.0 s']);

    const failing = lines();
    const error = new Error('Error code 13: disk full of Zorblax Press');
    const failed = expect(watchDb(db(1, error), failing.note, now).run('x')).rejects.toBe(error);
    const unread = expect(watchDb(db(1, error), failing.note, now).all('x')).rejects.toBe(error);
    await vi.runAllTimersAsync();
    await Promise.all([failed, unread]);
    expect(failing.said).toEqual(['saving failed: Error 13', 'error in reading: Error 13']);
  });
});

it('makes a report of them, with the beeps that came late', () => {
  expect(reportOf({
    lines: ['2026-03-05 18:00:01.000 screen home'], timeZone: ZONE,
    problems: [{ what: 'beep', at: at('2026-03-05 17:05'), lateMs: 61_400 }, { what: 'reminder', at: at('2026-03-04 09:30'), lateMs: 600_000 }],
  })).toBe([
    'RepLog problem report', 'Only times, and the names of screens and sheets. No exercises, gyms, weights or notes.', '',
    '2026-03-04 09:30 reminder late by 600 s', '2026-03-05 17:05 beep late by 61 s', '', '2026-03-05 18:00:01.000 screen home', '',
  ].join('\n'));
});
