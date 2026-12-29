import type { Db } from './db';
import { lastSetTimes } from './machines';
import { createStore } from './store';

/**
 * Brings back what a set was logged on after it was deleted or hidden, or the set would not be seen: machines,
 * and machines and exercises at a gym. For when rows of another device have come in. Each is dated as its last
 * set, so that every device makes the same row.
 */
export async function reviveUsed(db: Db): Promise<void> {
  const gone = await db.all<{ table: string; id: string; updated_at: number }>(
    `SELECT 'machines' AS "table", id, updated_at FROM machines WHERE deleted = 1
     UNION ALL SELECT 'machine_gyms', id, updated_at FROM machine_gyms WHERE deleted = 1
     UNION ALL SELECT 'exercise_gyms', id, updated_at FROM exercise_gyms WHERE deleted = 1 OR available = 0`);
  if (gone.length === 0) return;
  const lastSets = await lastSetTimes(db);
  for (const { table, id, updated_at } of gone) {
    const lastSet = lastSets.get(id) ?? 0;
    if (lastSet <= updated_at) continue;
    const store = createStore(db, { now: () => lastSet, newId: () => { throw new Error('A revived row has an id'); } });
    await store.put(table, table === 'exercise_gyms' ? { id, available: 1 } : { id });
  }
}
