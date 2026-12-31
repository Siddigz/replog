// The words of the log that is kept on this phone, for finding out why the app froze or failed. A line is made only of words
// from the lists here and of numbers, so that no name of an exercise or a gym, no weight and no note can get in.
import { toLocal } from '../core/dates';
import { ChoiceError, NotFitnotesError } from '../data/fitnotes';
import type { Around } from '../data/queue';
import { BadBackupError } from '../data/transfer';
import { Refused } from './refused';

/** The addresses of the screens, as the files in src/app are called. */
export const SCREENS = [
  'home', 'backup', 'credits', 'day', 'exercise/[id]', 'find', 'gym/[id]', 'import', 'licences', 'licences/[row]', 'pieces', 'settings', 'stats',
  'workout', 'workouts', '+not-found',
] as const;

export const SHEETS = [
  'add exercise', 'add gym', 'add machine', 'another name', 'backup copies', 'backup key', 'backup new key', 'backup off', 'backup on', 'bests',
  'body weight', 'day type', 'delete exercise', 'delete gym', 'delete machine', 'deleted machines', 'earlier weights', 'edit set', 'empty weight',
  'exercise choice', 'exercise kind', 'exercise name', 'exercise settings', 'exercise settings unread', 'export', 'gym place', 'gym settings', 'hide', 'join machine',
  'join machines', 'join unread', 'make key', 'not imported', 'notifications', 'old machine', 'own exercise', 'picture', 'pieces', 'remove import',
  'remove workout', 'rest', 'restore', 'review', 'same machine', 'start over', 'updates', 'which machine',
] as const;
export type SheetName = typeof SHEETS[number];

const STEPS = ['opens', 'on screen', 'closing by back', 'closing by its button', 'closing by a tap outside', 'closed'] as const;

const TAPS = { nothing: 'reached nothing', catcher: 'held back, too soon after a change' };
const PLACES = { app: 'the app', screen: 'a screen', reading: 'reading', promise: 'a promise' };
const KINDS = ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError'];

/** What the app says no with, on purpose. They have no name of their own, and a release build shortens those of classes. */
const REFUSALS: [new (...args: never[]) => Error, string][] = [
  [Refused, 'Refused'],
  [ChoiceError, 'ChoiceError'],
  [BadBackupError, 'BadBackupError'],
  [NotFitnotesError, 'NotFitnotesError'],
];
const refusalOf = (error: unknown): string | undefined => REFUSALS.find(([kind]) => error instanceof kind)?.[1];

export type Happening =
  | { what: 'screen'; name: typeof SCREENS[number] | 'other' }
  | { what: 'sheet'; name: SheetName; step: typeof STEPS[number] }
  /** On nothing that can be pressed, or on something that takes no tap for a moment. */
  | { what: 'tap'; on: keyof typeof TAPS }
  | { what: 'saving' | 'reading'; step: 'slow' | 'waits'; ms: number }
  | { what: 'saving'; step: 'failed'; error: unknown }
  | { what: 'error'; where: keyof typeof PLACES; error: unknown };

// The types already allow nothing else. This also holds for what comes in some other way.
const oneOf = (list: readonly string[], word: string): string => (list.includes(word) ? word : 'other');
const wordOf = (words: Record<string, string>, key: string): string => (Object.hasOwn(words, key) ? words[key] : 'other');
const seconds = (ms: number): string => (typeof ms === 'number' && Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)} s` : '?');

const FRAMES = 6;

/** Its kind, the number that SQLite gives it, and where in the code it was. Never its text, which can hold what was typed. */
function errorText(error: unknown): string {
  if (!(error instanceof Error)) return 'other';
  const code = /^Error code (\d{1,3}):/.exec(error.message)?.[1];
  const places = [...(error.stack ?? '').matchAll(/index\.android\.bundle:(\d+:\d+)\)?$/gm)].slice(0, FRAMES).map(([, place]) => place);
  return [refusalOf(error) ?? oneOf(KINDS, error.name), ...(code ? [code] : []), ...(places.length > 0 ? ['at', ...places] : [])].join(' ');
}

export function lineOf(happening: Happening): string {
  switch (happening.what) {
    case 'screen': return `screen ${oneOf(SCREENS, happening.name)}`;
    case 'sheet': return `sheet ${oneOf(SHEETS, happening.name)} ${oneOf(STEPS, happening.step)}`;
    case 'tap': return `tap ${wordOf(TAPS, happening.on)}`;
    case 'saving':
    case 'reading':
      if (happening.step === 'failed') {
        const refusal = refusalOf(happening.error);
        return refusal ? `saving refused: ${refusal}` : `saving failed: ${errorText(happening.error)}`;
      }
      return happening.step === 'waits' ? `${happening.what} still goes on after ${seconds(happening.ms)}` : `${happening.what} took ${seconds(happening.ms)}`;
    case 'error': return `error in ${wordOf(PLACES, happening.where)}: ${errorText(happening.error)}`;
    default: return 'other';
  }
}

/** `segments` are those of the file, so `[id]` in place of what was opened. */
export function screenOf(segments: readonly string[]): typeof SCREENS[number] | 'other' {
  const name = segments.join('/') || 'home';
  return SCREENS.find((one) => one === name) ?? 'other';
}

const SLOW_MS = 1000;
const WAITS_MS = 5000;

/** Time in front only: a save can be paused with the app, and that is no slow save. */
export function createFrontClock(clock: () => number): { now(): number; show(inFront: boolean): void } {
  let away = 0;
  let leftAt: number | null = null;
  const now = () => (leftAt ?? clock()) - away;
  return {
    now,
    show(inFront) {
      if (!inFront) leftAt ??= clock();
      else if (leftAt !== null) {
        away += clock() - leftAt;
        leftAt = null;
      }
    },
  };
}

/** For the queue of the database: notes what fails, takes long or never ends. Waiting for its turn does not count, so that the
 * one that holds up the others is named. */
export function watchWork(note: (happening: Happening) => void, now: () => number): Around {
  return async (what, work) => {
    const start = now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const lookAfter = (ms: number) => {
      timer = setTimeout(() => {
        const left = WAITS_MS - (now() - start);
        // While the app is away the clock stands still, so this must not ask again at once.
        if (left > 0) lookAfter(Math.max(left, 250));
        else note({ what, step: 'waits', ms: WAITS_MS });
      }, ms);
    };
    lookAfter(WAITS_MS);
    try {
      const result = await work();
      const ms = now() - start;
      if (ms >= SLOW_MS) note({ what, step: 'slow', ms });
      return result;
    } catch (error) {
      note(what === 'saving' ? { what: 'saving', step: 'failed', error } : { what: 'error', where: 'reading', error });
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
}

interface Kept {
  /** Oldest first. */
  lines: string[];
  /** Beeps and reminders that Android held back, newest first. */
  problems: { what: 'beep' | 'reminder'; at: number; lateMs: number }[];
  timeZone: string;
}

/** The file that the owner can send. */
export function reportOf({ lines, problems, timeZone }: Kept): string {
  const late = [...problems].reverse().map(({ what, at, lateMs }) => {
    const { date, minute } = toLocal(at, timeZone);
    const time = [Math.floor(minute / 60), minute % 60].map((part) => String(part).padStart(2, '0')).join(':');
    return `${date} ${time} ${what === 'beep' ? 'beep' : 'reminder'} late by ${Math.round(lateMs / 1000)} s`;
  });
  return [
    'RepLog problem report', 'Only times, and the names of screens and sheets. No exercises, gyms, weights or notes.', '',
    ...late, ...(late.length > 0 ? [''] : []), ...lines, '',
  ].join('\n');
}
