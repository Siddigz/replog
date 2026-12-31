import { useEffect } from 'react';
import { AppState } from 'react-native';
import { askLocation, readLocation, whyNoLocation } from '../device/location';
import type { NoLocation } from '../device/location';
import { arrive, createLookout, hasPlaces, noteUnknown, savePlace } from '../view/arrival';
import type { Moved } from '../view/gyms';
import type { App } from './app';

/** Chooses the gym the owner is at, also for a workout without a set, when the app opens and when it comes back to the front or a workout starts, once a gym has a place. */
export function useArrival(app: App, onMoved: (moved: Moved) => void): void {
  useEffect(() => {
    app.tellMoved = onMoved;
    const check = createLookout(async () => {
      // Before anything is read, so that it is not after a workout that starts now.
      const askedAt = app.now();
      if (!await hasPlaces(app.store)) return false;
      const reading = await readLocation().catch(() => null);
      const arrival = reading && await arrive(app.store, reading, askedAt, app.now());
      if (arrival?.moved) app.tellMoved(arrival.moved);
      app.unknown = await noteUnknown(app, app.unknown, reading, askedAt, app.now());
      app.changes.notify();
      return true;
    }, app.now);

    app.locate = () => check(true);
    check();
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') check(); });
    return () => listener.remove();
  }, [app, onMoved]);
}

export interface PlaceProblem {
  /** Short enough to fit in a message, after `NOT_SAVED`. */
  text: string;
  /** Whether the settings of the phone can solve it. */
  inSettings: boolean;
}

export const NOT_SAVED = 'Place not saved.';

const NOT_FOUND: PlaceProblem = { text: 'Your location was not found.', inSettings: false };
const PROBLEMS: Record<NoLocation, PlaceProblem> = {
  refused: { text: 'RepLog may not use your location.', inSettings: true },
  approximate: { text: 'RepLog needs your precise location.', inSettings: true },
  off: { text: 'Location is switched off on this phone.', inSettings: false },
  unknown: NOT_FOUND,
};

/** What keeps the app from choosing gyms, or null. It never asks for permission. */
export async function arrivalProblem(): Promise<PlaceProblem | null> {
  const why = await whyNoLocation().catch(() => null);
  return why && PROBLEMS[why];
}

/** Saves that this gym is where the owner is now, asking for permission if needed. Gives what went wrong, or null. */
export async function savePlaceHere(app: App, gymId: string): Promise<PlaceProblem | null> {
  try {
    const askedAt = app.now();
    const answer = await askLocation();
    if (typeof answer === 'string') return PROBLEMS[answer];
    const saved = await savePlace(app.store, gymId, answer, askedAt, app.now());
    if (saved?.moved) app.tellMoved(saved.moved);
    return saved ? null : NOT_FOUND;
  } catch {
    return { text: 'That did not work. Try again.', inSettings: false };
  }
}
