import { closeStale } from '../core/visits';
import type { Db } from './db';
import { lastSetTimes } from './machines';
import { isImported } from './past';
import { createStore } from './store';

/**
 * Brings back what a set was logged on after it was deleted or hidden, or the set would not be seen: workouts, machines,
 * and machines and exercises at a gym. For when rows of another device have come in. Each is dated as its last
 * set, so that every device makes the same row. Tells whether there was anything.
 */
export async function reviveUsed(db: Db): Promise<boolean> {
  // First, since the sets of a deleted workout do not count for a machine.
  const hasWorkouts = await reviveWorkouts(db);
  const gone = await db.all<{ table: string; id: string; updated_at: number }>(
    `SELECT 'machines' AS "table", id, updated_at FROM machines WHERE deleted = 1
     UNION ALL SELECT 'machine_gyms', id, updated_at FROM machine_gyms WHERE deleted = 1
     UNION ALL SELECT 'exercise_gyms', id, updated_at FROM exercise_gyms WHERE deleted = 1 OR available = 0`);
  if (gone.length === 0) return hasWorkouts;
  let hasOthers = false;
  const lastSets = await lastSetTimes(db);
  for (const { table, id, updated_at } of gone) {
    const lastSet = lastSets.get(id) ?? 0;
    if (lastSet <= updated_at) continue;
    const store = createStore(db, { now: () => lastSet, newId: () => { throw new Error('A revived row has an id'); } });
    await store.put(table, table === 'exercise_gyms' ? { id, available: 1 } : { id });
    hasOthers = true;
  }
  return hasWorkouts || hasOthers;
}

/**
 * The app only removes a workout that is empty. So one with a set was empty on the phone that removed it, whenever the set
 * was logged. It is dated just after that, and ended if it was over by then.
 */
async function reviveWorkouts(db: Db): Promise<boolean> {
  const gone = await db.all<{ id: string; started_at: number; ended_at: number | null; updated_at: number; last_set_at: number | null }>(
    `SELECT w.id, w.started_at, w.ended_at, w.updated_at, MAX(s.logged_at) AS last_set_at
     FROM workouts w JOIN sets s ON s.workout_id = w.id AND s.deleted = 0 WHERE w.deleted = 1 GROUP BY w.id`);
  const store = createStore(db, { now: () => 0, newId: () => { throw new Error('A revived row has an id'); } });
  for (const { id, started_at: startedAt, ended_at, updated_at, last_set_at: lastSetAt } of gone) {
    const over = ended_at === null && closeStale({ startedAt, lastSetAt }, updated_at);
    await store.put('workouts', { id, ...(over && { ended_at: over.endedAt }) });
  }
  return gone.length > 0;
}

/**
 * Undoes the end of a workout that a phone gave it for being left open, when sets came after that end: they were logged on
 * another phone, and had not reached this one. An end by hand is never at the very time of a set.
 */
export async function goOn(db: Db, now: number): Promise<void> {
  const ended = await db.all<{ id: string; started_at: number; last_set_at: number }>(
    `SELECT w.id, w.started_at, MAX(s.logged_at) AS last_set_at
     FROM workouts w JOIN sets s ON s.workout_id = w.id AND s.deleted = 0
     WHERE w.deleted = 0 AND EXISTS (SELECT 1 FROM sets e WHERE e.workout_id = w.id AND e.logged_at = w.ended_at)
     GROUP BY w.id HAVING MAX(s.logged_at) > w.ended_at`);
  const store = createStore(db, { now: () => 0, newId: () => { throw new Error('A workout that goes on has an id'); } });
  for (const { id, started_at: startedAt, last_set_at: lastSetAt } of ended) {
    // One from FitNotes has made-up times.
    if (!isImported(id)) await store.put('workouts', { id, ended_at: closeStale({ startedAt, lastSetAt }, now)?.endedAt ?? null });
  }
}
