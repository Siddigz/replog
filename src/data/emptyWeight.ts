// What a machine weighs with no plates on can be entered after it was used for a while. When the weights until then were
// logged without it, those sets stay as they are. The time it counts from is kept with the settings, and it is added when
// older sets are read, so that they compare with new ones.
import { convert } from '../core/units';
import type { Unit } from '../core/types';
import type { Db } from './db';
import { machineGroups } from './machines';

const PREFIX = 'empty-from|';

/** The id in `settings`, for a machine or an exercise that uses none. The value is a time. */
export const emptyFromId = (of: string): string => `${PREFIX}${of}`;

interface OfSet { exercise_id: string; machine_id: string | null; unit: Unit | null; logged_at: number | null }

/** Gives what to add to the weight of a set, in the unit of that set. */
export async function readMissing(db: Db): Promise<(set: OfSet) => number> {
  const rows = await db.all<{ id: string; value: string }>(
    'SELECT id, value FROM settings WHERE id > ? AND id < ? AND deleted = 0 AND value IS NOT NULL', [PREFIX, `${PREFIX}\uffff`]);
  if (rows.length === 0) return () => 0;
  const from = new Map(rows.map(({ id, value }) => [id.slice(PREFIX.length), Number(JSON.parse(value))]));
  const groups = await machineGroups(db);
  const exercises = new Map((await db.all<{ id: string; bar_weight: number | null; bar_unit: Unit | null }>(
    'SELECT id, bar_weight, bar_unit FROM exercises')).map((exercise) => [exercise.id, exercise]));

  return ({ exercise_id: exerciseId, machine_id: machineId, unit, logged_at: loggedAt }) => {
    const start = from.get(machineId ?? exerciseId);
    if (start === undefined || (loggedAt !== null && loggedAt >= start)) return 0;
    const machine = machineId === null ? undefined : groups.get(machineId)?.end;
    const exercise = exercises.get(exerciseId);
    const [empty, own] = machine ? [machine.empty_weight, machine.empty_unit] : [exercise?.bar_weight, exercise?.bar_unit];
    if (!empty) return 0;
    return own && unit ? Math.round(convert(empty, own, unit) * 100) / 100 : empty;
  };
}
