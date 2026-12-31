// Suggestions swiped away for now. Nothing of it is saved: the screen of the workout forgets it when it is left.
import { MAX_PICKS } from '../core/next';

export interface Swipes {
  /** The ids of the exercises. */
  gone: readonly string[];
  /** Those of them whose place is still closing. */
  closing: readonly string[];
}

export const NONE_SWIPED: Swipes = { gone: [], closing: [] };

export const swipe = (swipes: Swipes, id: string): Swipes =>
  (swipes.gone.includes(id) ? swipes : { gone: [...swipes.gone, id], closing: [...swipes.closing, id] });

/** Its place has closed. */
export const closed = (swipes: Swipes, id: string): Swipes =>
  (swipes.closing.includes(id) ? { ...swipes, closing: swipes.closing.filter((one) => one !== id) } : swipes);

/** The first three that are left, and between them those that are closing. */
export function nextRows<T extends { exerciseId: string }>(next: T[], { gone, closing }: Swipes): { exercise: T; isClosing: boolean }[] {
  const shown = new Set(next.filter(({ exerciseId }) => !gone.includes(exerciseId)).slice(0, MAX_PICKS));
  return next.filter((exercise) => shown.has(exercise) || closing.includes(exercise.exerciseId))
    .map((exercise) => ({ exercise, isClosing: !shown.has(exercise) }));
}

const SPARE = 4;
const STEP = 12;

/** How many to read, so that the next one is there at once. It goes up in steps, as each one reads the workout again. */
export const asked = ({ gone }: Swipes): number => Math.ceil((gone.length + MAX_PICKS + SPARE) / STEP) * STEP;

/** In dp, as everything below. Android's own swipe for going back begins this close to an edge. */
const BACK_EDGE = 40;
const LEAST_MOVE = 10;
const FAR = 0.35;
/** A quick one, in dp per millisecond, needs less distance. */
const QUICK = 0.5;
const LEAST_QUICK = 24;

/**
 * What a finger that went down at `x` does to a card: null while it can still be a tap or scroll the page. Close to an edge it is
 * taken too, so that it does not end as a tap, but the card stays where it is.
 */
export function sideways({ x, screen, dx, dy, touches }: { x: number; screen: number; dx: number; dy: number; touches: number }): 'swipe' | 'edge' | null {
  if (touches !== 1 || Math.abs(dx) < LEAST_MOVE || Math.abs(dx) <= 1.5 * Math.abs(dy)) return null;
  return x >= BACK_EDGE && x <= screen - BACK_EDGE ? 'swipe' : 'edge';
}

/** Whether a card that is let go there goes away. Otherwise it comes back. */
export function isGoing({ dx, speed, width }: { dx: number; speed: number; width: number }): boolean {
  const isQuick = Math.abs(speed) >= QUICK;
  if (isQuick && Math.sign(speed) !== Math.sign(dx)) return false;
  return Math.abs(dx) >= (isQuick ? LEAST_QUICK : width * FAR);
}
