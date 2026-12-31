// The log of what happened last in the app, kept on this phone only. Its words are in src/view/trace.ts.
import trace from '../../modules/trace';
import { lineOf } from '../view/trace';
import type { Happening } from '../view/trace';

/** It never throws and nothing waits for it. */
export function note(happening: Happening): void {
  try {
    trace?.note(lineOf(happening));
  } catch {
    // The app goes on without it.
  }
}

/** To call every second, so that the phone notices when the app stands still. */
export function isAlive(openSheets: number): void {
  try {
    trace?.alive(openSheets);
  } catch {
    // The app goes on without it.
  }
}

export const readTrace = async (): Promise<string[]> => await trace?.read() ?? [];

type Handler = (error: unknown, isFatal?: boolean) => void;
declare const ErrorUtils: { getGlobalHandler(): Handler; setGlobalHandler(handler: Handler): void } | undefined;

let isNoting = false;

/** Notes the errors that nothing else catches, before the app does with them what it always did. */
export function noteErrors(): void {
  if (isNoting || typeof ErrorUtils === 'undefined') return;
  isNoting = true;
  const before = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error, isFatal) => {
    note({ what: 'error', where: 'app', error });
    before(error, isFatal);
  });
}
