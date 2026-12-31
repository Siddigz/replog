// The log of what happened last in the app, kept on this phone only. Its words are in src/view/trace.ts.
import { AppState } from 'react-native';
import trace from '../../modules/trace';
import { createFrontClock, lineOf } from '../view/trace';
import type { Happening, Place } from '../view/trace';

// React Native has it, but does not say so in its types.
declare const performance: { now(): number };

/** The time that the app was in front, in milliseconds. Setting the clock of the phone does not change it. */
export const inFront = createFrontClock(() => performance.now());
AppState.addEventListener('change', (state) => inFront.show(state === 'active'));

/** It never throws and nothing waits for it. */
export function note(happening: Happening): void {
  try {
    trace?.note(lineOf(happening));
  } catch {
    // The app goes on without it.
  }
}

/** Notes what kinds of views the phone finds at a place. */
export function noteAt({ x, y }: Place): void {
  try {
    trace?.at(x, y);
  } catch {
    // The app goes on without it.
  }
}

/** Notes how many windows of sheets there are, once a sheet that closed had the time to go. */
export function noteWindows(): void {
  try {
    trace?.windows();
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
// The part of Hermes that React Native itself uses for this, but only in a development build. It changes nothing for the promise.
declare const HermesInternal: {
  enablePromiseRejectionTracker?(options: { allRejections: boolean; onUnhandled(id: number, error: unknown): void }): void;
} | undefined;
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
  if (__DEV__ || typeof HermesInternal === 'undefined') return;
  try {
    HermesInternal?.enablePromiseRejectionTracker?.({ allRejections: true, onUnhandled: (_, error) => note({ what: 'error', where: 'promise', error }) });
  } catch {
    // Then those are not noted.
  }
}
