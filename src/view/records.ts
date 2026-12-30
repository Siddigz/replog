import { isHoldRecord, isRecord } from '../core/records';
import type { PastSession } from '../core/suggest';
import type { Unit } from '../core/types';
import { convert } from '../core/units';
import type { LoggedSet } from '../data/store';
import { loadOf } from './help';

/** A set of the workout in progress. */
export interface DoneSet {
  id: string;
  weight: number;
  /** The weight in words, where it can be help. */
  load: string | null;
  unit: Unit;
  reps: number | null;
  seconds: number | null;
  record: boolean;
}

/**
 * Marks which sets of an exercise were records, given what was done in earlier workouts, in `unit`. Worked out again
 * each time, so that it stays right after a set is changed or deleted.
 */
export function withRecords(
  sets: LoggedSet[], sessions: PastSession[], holds: { seconds: number[] }[], unit: Unit,
): DoneSet[] {
  const lifted = sessions.flatMap((session) => session.sets);
  const held = holds.flatMap(({ seconds }) => seconds);
  // The first day of an exercise has no records.
  const [knowsLifts, knowsHolds] = [lifted.some((set) => set.reps > 0), held.some((seconds) => seconds > 0)];

  return sets.map(({ id, exercise_id: exerciseId, weight: saved, unit: ownUnit, reps, seconds }) => {
    const [weight, itsUnit] = [saved ?? 0, ownUnit ?? unit];
    const set = { id, weight, load: seconds === null ? loadOf(exerciseId, weight, itsUnit) : null, unit: itsUnit, reps, seconds };
    if (seconds !== null) {
      const record = knowsHolds && isHoldRecord(held, seconds);
      held.push(seconds);
      return { ...set, record };
    }
    const lift = { weight: convert(set.weight, set.unit, unit), reps: reps ?? 0 };
    const record = knowsLifts && isRecord(lifted, lift);
    lifted.push({ ...lift, suggestedReps: null });
    return { ...set, record };
  });
}
