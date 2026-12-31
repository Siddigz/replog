import { readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChoiceError, NotFitnotesError, importFitnotes } from '../data/fitnotes';
import { createDb } from '../data/queue';
import { SyncError } from '../data/sync';
import { BadBackupError } from '../data/transfer';
import { checkClock, readWorkoutCsv } from '../data/workoutCsv';
import { Refused } from './refused';
import { PRESSES, SCREENS, SHEETS, createFrontClock, createPresses, lineOf, reportOf, screenOf, watchWork } from './trace';
import type { Happening } from './trace';
import { importReviewed, nothingYet, readLibrary } from './review';
import { ZONE, at, openTestStore } from './testStore';

const lines = (): { note(what: Happening): void; said: string[] } => {
  const said: string[] = [];
  return { said, note: (what) => { said.push(lineOf(what)); } };
};

describe('a line', () => {
  it('says what happened', () => {
    expect(lineOf({ what: 'screen', name: 'exercise/[id]' })).toBe('screen exercise/[id]');
    expect(lineOf({ what: 'sheet', name: 'exercise settings', step: 'closing by back' })).toBe('sheet exercise settings closing by back');
    expect(lineOf({ what: 'tap', on: 'nothing', at: { x: 341.6, y: 56.2 }, screen: { width: 384, height: 832.4 } })).toBe('tap reached nothing at 342, 56 of 384 x 832');
    expect(lineOf({ what: 'settings button', at: { x: 316, y: 32 }, size: { width: 48, height: 48 } })).toBe('settings button is at 316, 32, 48 x 48');
    expect(lineOf({ what: 'press', on: 'settings', step: 'taken' })).toBe('button settings pressed');
    expect(lineOf({ what: 'press', on: 'row', step: 'left' })).toBe('button row touched, and it did not count');
    expect(lineOf({ what: 'message', step: 'shown' })).toBe('a message is shown');
    expect(lineOf({ what: 'import', step: 'starts' })).toBe('import starts');
    expect(lineOf({ what: 'tap', on: 'catcher' })).toBe('tap held back, too soon after a change');
    expect(lineOf({ what: 'saving', step: 'slow', ms: 1234 })).toBe('saving took 1.2 s');
    expect(lineOf({ what: 'saving', step: 'waits', ms: 5000 })).toBe('saving still goes on after 5.0 s');
  });

  it('notes plus and minus once in a row, so that nobody can count them', () => {
    const { note, said } = lines();
    const press = createPresses(note);
    for (const on of ['settings', 'number', 'number', 'number', 'log', 'log', 'number'] as const) press(on, 'taken');
    expect(said).toEqual(['settings', 'number', 'log', 'log', 'number'].map((on) => `button ${on} pressed`));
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
    expect(lineOf({ what: 'error', where: 'promise', error: new RangeError('x') })).toMatch(/^error in a promise: RangeError/);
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
        { what: secret, name: secret }, { what: 'press', on: secret, step: secret }, { what: 'message', step: secret }, { what: 'import', step: secret },
        { what: 'tap', on: 'nothing', at: { x: secret, y: secret }, screen: { width: secret, height: secret } }, { what: 'tap', on: 'nothing' },
        { what: 'settings button', at: { x: secret, y: secret }, size: { width: secret, height: secret } },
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

  it('gets in from a file that is refused: no name, no line and no column of it', async () => {
    const HEAD = 'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe';
    const line = (start: string, reps = '8') => `Gym Quux,"5 Feb 2026, ${start}",,my sore knee,Zorblax Press,,,0,normal,137.5,${reps},,,`;
    const file = (...lines: string[]) => [HEAD, ...lines].join('\n');
    const reasonOf = async (work: () => unknown): Promise<Error> => {
      try {
        await work();
      } catch (error) {
        return error as Error;
      }
      throw new Error('It was not refused');
    };
    const { db, store } = await openTestStore(1000);
    await store.seedLibrary();
    const library = await readLibrary(store);
    const moved = readWorkoutCsv(file(line('20:56')))!;
    const refused = [
      await reasonOf(() => readWorkoutCsv(file(line('19:56', 'Zorblax')))),
      await reasonOf(() => readWorkoutCsv(file(line('19:56'), `${line('19:56')}"`.replace('my sore', '"my sore')))),
      await reasonOf(() => readWorkoutCsv(`${HEAD},reps\n${line('19:56')},137.5`)),
      await reasonOf(() => readWorkoutCsv(HEAD)),
      await reasonOf(() => importReviewed(db, readWorkoutCsv(file(line('19:56')))!, library, nothingYet, ZONE)),
    ];
    await importFitnotes(db, readWorkoutCsv(file(line('19:56')))!, new Map([[moved.exercises[0].id, 'Leg_Press']]), ZONE);
    refused.push(await reasonOf(() => checkClock(db, moved)));

    expect(refused.map((error) => lineOf({ what: 'saving', step: 'failed', error }))).toEqual([
      ...Array(4).fill('saving refused: NotFitnotesError'), 'saving refused: Refused', 'saving refused: NotFitnotesError',
    ]);
    for (const error of refused) {
      error.stack = `Error: ${error.message} ${all}\n    at a (address at index.android.bundle:1:42)`;
      for (const where of ['app', 'screen', 'reading', 'promise'] as const) {
        expect(lineOf({ what: 'error', where, error })).toMatch(/^error in (the app|a screen|reading|a promise): (NotFitnotesError|Refused) at 1:42$/);
      }
    }
  });

  it('gets in from the online backup: no key and no address', () => {
    const key = 'c0ffee'.repeat(10), address = 'https://made-up.example.workers.dev';
    const failed = new TypeError(`Network request failed: ${address}/sync?key=${key}`, { cause: key });
    failed.stack = `TypeError: ${address}/sync?key=${key}\n    at ${address}:8443:12\n    at a (address at index.android.bundle:1:42)`;
    const sync = Object.assign(new SyncError('key'), { url: address, key });
    for (const error of [failed, sync, key, address, { url: address, key }]) {
      const made: Happening[] = [
        { what: 'error', where: 'app', error }, { what: 'error', where: 'screen', error }, { what: 'error', where: 'promise', error },
        { what: 'error', where: 'reading', error }, { what: 'saving', step: 'failed', error },
      ];
      expect(made.map(lineOf).join('\n')).not.toMatch(/c0ffee|made-up|workers|https|8443/);
    }
    expect(lineOf({ what: 'error', where: 'promise', error: failed })).toBe('error in a promise: TypeError at 1:42');
    expect(screenOf(['backup', key])).toBe('other');
  });

  it('is needed to know a screen: each file has its name on the list', () => {
    const files = readdirSync('src/app', { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx') && file !== '_layout.tsx');
    const names = files.map((file) => file.replace(/\.tsx$/, '').replace(/(^|\/)index$/, '') || 'home');
    expect(names.sort()).toEqual([...SCREENS].sort());
  });

  it('is in the names of the lists', () => {
    for (const name of [...SCREENS, ...SHEETS, ...PRESSES]) expect(name).toMatch(/^[a-z+][a-z /[\]+-]*$/);
  });
});

describe('watching what is saved', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
  /** `takes` is how long each statement is busy. The clock only knows the time in front. */
  const open = (takes: number, error?: Error) => {
    const { note, said } = lines();
    const front = createFrontClock(() => Date.now());
    const busy = async () => {
      await wait(takes);
      if (error) throw error;
    };
    const db = createDb({ run: busy, all: async () => { await busy(); return []; } }, watchWork(note, front.now));
    return { db, said, front };
  };

  it('says nothing when all goes well', async () => {
    const { db, said } = open(250);
    const done = Promise.all([db.run('x'), db.all('x'), db.transaction(async () => 5)]);
    await vi.runAllTimersAsync();
    expect((await done)[2]).toBe(5);
    expect(said).toEqual([]);
  });

  it('does not count the wait for others', async () => {
    const { db, said } = open(700);
    // The last of them is done only after 7 seconds.
    for (let i = 0; i < 10; i++) void db.run('x');
    await vi.runAllTimersAsync();
    expect(said).toEqual([]);
  });

  it('says when saving is slow, and when it does not end', async () => {
    const slow = open(2000);
    void slow.db.run('INSERT', ['Zorblax Press']);
    await vi.runAllTimersAsync();
    expect(slow.said).toEqual(['saving took 2.0 s']);

    const never = open(1);
    // The outer one waits for the transaction that it is in.
    void never.db.transaction(() => never.db.run('x'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(never.said).toEqual(['saving still goes on after 5.0 s']);
  });

  it('names a slow or hanging read, and not the save that waits behind it', async () => {
    const slow = open(8000);
    void slow.db.all('x');
    await vi.runAllTimersAsync();
    expect(slow.said).toEqual(['reading still goes on after 5.0 s', 'reading took 8.0 s']);

    const { note, said } = lines();
    const db = createDb({ run: async () => {}, all: () => new Promise(() => {}) }, watchWork(note, () => Date.now()));
    void db.all('SELECT "Zorblax Press"');
    void db.run('x');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(said).toEqual(['reading still goes on after 5.0 s']);
  });

  it('does not count the time away, nor a clock that was set', async () => {
    const { db, said, front } = open(3000);
    void db.run('x');
    await vi.advanceTimersByTimeAsync(400);
    front.show(false);
    await vi.advanceTimersByTimeAsync(2500);
    front.show(true);
    await vi.runAllTimersAsync();
    expect(said).toEqual([]);

    const long = open(20_000);
    void long.db.run('x');
    await vi.advanceTimersByTimeAsync(3000);
    long.front.show(false);
    await vi.advanceTimersByTimeAsync(10_000);
    long.front.show(true);
    expect(long.said).toEqual([]);
    await vi.advanceTimersByTimeAsync(1900);
    expect(long.said).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(long.said).toEqual(['saving still goes on after 5.0 s']);
  });

  it('says what failed, and passes the failure on', async () => {
    const error = new Error('Error code 13: disk full of Zorblax Press');
    const { db, said } = open(1, error);
    const failed = expect(db.run('x')).rejects.toBe(error);
    const unread = expect(db.all('x')).rejects.toBe(error);
    await vi.runAllTimersAsync();
    await Promise.all([failed, unread]);
    expect(said).toEqual(['saving failed: Error 13', 'error in reading: Error 13']);
  });
});

it('makes a report of them, with the beeps that came late', () => {
  expect(reportOf({
    lines: ['2026-03-05 18:00:01.000 screen home'], timeZone: ZONE,
    problems: [{ what: 'beep', at: at('2026-03-05 17:05'), lateMs: 61_400 }, { what: 'reminder', at: at('2026-03-04 09:30'), lateMs: 600_000 }],
  })).toBe([
    'RepLog problem report', 'Only times, places on the screen, and the names of screens, sheets and kinds of buttons. No exercises, gyms, weights or notes.', '',
    '2026-03-04 09:30 reminder late by 600 s', '2026-03-05 17:05 beep late by 61 s', '', '2026-03-05 18:00:01.000 screen home', '',
  ].join('\n'));
});
