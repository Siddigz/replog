import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COLUMNS, STEPS, VERSION, upgrade } from './backupVersions';
import type { Db } from './db';
import { openNodeDb } from './nodeDb';
import { TABLES, migrate } from './schema';
import { importJson, previewJson } from './transfer';
import type { Row } from './transfer';

const WHAT_TO_DO = 'The tables or columns changed, so older exports could no longer be restored. '
  + 'Do the three things at the top of src/data/backupVersions.ts';

const fixture = (version: number) => join(import.meta.dirname, 'fixtures', `backup-v${version}.json`);
const versions = Array.from({ length: VERSION }, (_, i) => i + 1);

async function newDb(): Promise<Db> {
  const db = openNodeDb();
  await migrate(db);
  return db;
}

it('the database has what an export of this version is known to have', async () => {
  const db = await newDb();
  const now = Object.fromEntries(await Promise.all(TABLES.map(async (table) => [
    table, (await db.all<{ name: string }>('SELECT name FROM pragma_table_info(?)', [table]))
      .map(({ name }) => name).filter((name) => name !== 'dirty').sort(),
  ] as const)));
  expect(now, WHAT_TO_DO).toEqual(COLUMNS);
});

it('there is a step to each version after the first, and an export of each', () => {
  expect(STEPS.length, WHAT_TO_DO).toBe(VERSION - 1);
  for (const version of versions) expect(existsSync(fixture(version)), `${fixture(version)} is missing. ${WHAT_TO_DO}`).toBe(true);
});

describe.each(versions)('an export of version %i', (version) => {
  const text = readFileSync(fixture(version), 'utf8');

  it('is restored whole', async () => {
    const file = JSON.parse(text) as { version: number; tables: Record<string, Row[]> };
    expect(file.version).toBe(version);
    const db = await newDb();
    const rows = Object.values(file.tables).flat();
    expect(await importJson(db, text)).toEqual({ added: rows.length, updated: 0 });
    expect((await previewJson(await newDb(), text)).added).toMatchObject({ workouts: 2, sets: 3, gyms: 3, machines: 2 });
    // What must never be lost, whatever the tables are by then.
    expect(await db.all(
      `SELECT w.date, e.name, s.weight, s.unit, s.reps, s.seconds, s.logged_at FROM sets s
       JOIN workouts w ON w.id = s.workout_id JOIN exercises e ON e.id = s.exercise_id WHERE s.deleted = 0 ORDER BY s.id`)).toEqual([
      { date: '2026-01-05', name: 'Made-up Press', weight: 62.5, unit: 'kg', reps: 8, seconds: null, logged_at: 1767636060000 },
      { date: '2026-01-05', name: 'Made-up Press', weight: 135, unit: 'lb', reps: 6, seconds: null, logged_at: 1767636060000 },
      { date: '2026-01-07', name: 'Made-up Hang', weight: 0, unit: 'lb', reps: null, seconds: 45, logged_at: 1767808860000 },
    ]);
    expect(await db.all('SELECT date, value, unit FROM body_weights')).toEqual([{ date: '2026-01-05', value: 70.5, unit: 'kg' }]);
  });
});

it('an older file goes through every step after its version, in order', () => {
  const add = (name: string) => (tables: Record<string, unknown>) => ({ ...tables, steps: [...(tables.steps as string[]), name] });
  const steps = [add('to 2'), add('to 3')];
  expect(upgrade({ steps: [] }, 1, steps)).toEqual({ steps: ['to 2', 'to 3'] });
  expect(upgrade({ steps: [] }, 2, steps)).toEqual({ steps: ['to 3'] });
  expect(upgrade({ steps: [] }, 3, steps)).toEqual({ steps: [] });
});
