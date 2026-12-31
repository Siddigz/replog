// The import of a phone that did it, or was in the middle of it, with version 2 of the app, which read only FitNotes backups.
// The answers and the export in the fixture were written by that version. Made-up data.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import type { FitnotesData } from '../data/fitnotes';
import { readImported, removeFitnotes } from '../data/fitnotes';
import { TABLES } from '../data/schema';
import { exportJson, importJson } from '../data/transfer';
import { hasAnswers, importReviewed, readAnswers, readLibrary, reviewOf, saveAnswers } from './review';
import { openTestStore } from './testStore';
import type { TestStore } from './testStore';

const { file, answers, export: old } = JSON.parse(
  readFileSync(join(import.meta.dirname, '../data/fixtures/import-v2.json'), 'utf8'),
) as { file: FitnotesData; answers: string; export: { tables: Record<string, { id: string }[]> } };
const KEYS = ['1|Red Press|reps', '2|Assisted Pull Up|reps', '3|Push Ups|reps', '4|Wiggle|reps', '5|Forearm Pull-ups|reps'];

let test: TestStore;
beforeEach(async () => {
  test = await openTestStore(Date.UTC(2026, 11, 31, 12));
  await importJson(test.db, JSON.stringify(old));
  await test.db.run("INSERT OR REPLACE INTO local (key, value) VALUES ('fitnotes', ?)", [answers]);
});
const tables = async () => Object.fromEntries(await Promise.all(TABLES.map(async (table) => [table, await test.db.all(`SELECT * FROM ${table} ORDER BY id`)])));
const saved = () => test.db.all("SELECT value FROM local WHERE key = 'fitnotes'");
const bring = async () => importReviewed(test.db, file, await readLibrary(test.store), await readAnswers(test.db, file), 'UTC');

it('goes on with the answers', async () => {
  expect(await hasAnswers(test.db)).toBe(true);
  const read = await readAnswers(test.db, file);
  expect(read).toEqual({
    becomes: {
      [KEYS[0]]: { to: 'library', exerciseId: 'Leg_Press' }, [KEYS[1]]: { to: 'library', exerciseId: 'Pullups' },
      [KEYS[3]]: { to: 'own', name: 'My Wiggle', kind: 'machine', muscles: ['chest'] },
    },
    home: {}, othersRight: true,
  });
  const rows = reviewOf(file, await readLibrary(test.store), read, '2026-12-31');
  expect(rows.map(({ key }) => key)).toEqual(KEYS);
  expect(rows.map(({ title }) => title)).toEqual(['Leg Press', 'Pull-Up', 'Push-Up', 'My Wiggle', 'Forearm Pull-ups']);
  await saveAnswers(test.db, file, read);
  expect(await saved()).toEqual([{ value: answers }]);
});

it('knows every row when the same file is imported again', async () => {
  const before = await tables();
  expect(await bring()).toMatchObject({ workouts: 0, sets: 0, bodyWeights: 0, there: 5, differing: 0 });
  expect(await tables()).toEqual(before);
});

it('makes the same rows as that version did', async () => {
  const ids = (all: Record<string, unknown[]>) => Object.fromEntries(
    Object.entries(all).map(([table, rows]) => [table, (rows as { id: string }[]).map(({ id }) => id).filter((id) => id.startsWith('fn-')).sort()]));
  await removeFitnotes(test.db);
  expect(await bring()).toMatchObject({ workouts: 2, sets: 5, bodyWeights: 1, there: 0 });
  expect(ids(await tables())).toEqual(ids(old.tables));
});

it('is removed whole', async () => {
  expect(await readImported(test.db)).toMatchObject({ workouts: 2, sets: 5, bodyWeights: 1 });
  await removeFitnotes(test.db);
  expect(await readImported(test.db)).toBeNull();
  for (const [table, rows] of Object.entries(await tables())) {
    expect((rows as { id: string }[]).filter(({ id }) => id.startsWith('fn-')), table).toEqual([]);
  }
});

it('keeps its answers and rows when a file of another app comes too', async () => {
  const strong: FitnotesData = { ...file, from: 'strong', asksUnit: true, bodyWeights: [] };
  expect(await readAnswers(test.db, strong)).toEqual({ becomes: {}, home: {}, othersRight: false });
  const answered = await readAnswers(test.db, file);
  const chosen = { ...answered, becomes: { ...answered.becomes, [KEYS[4]]: { to: 'skip' as const } }, unit: 'kg' as const };
  await saveAnswers(test.db, strong, chosen);
  expect(await readAnswers(test.db, strong)).toEqual(chosen);
  expect(await saved()).toEqual([{ value: answers }]);

  const before = old.tables.sets.length;
  expect(await importReviewed(test.db, strong, await readLibrary(test.store), chosen, 'UTC')).toMatchObject({ workouts: 2, sets: 5, there: 0, differing: 0 });
  const sets = await test.db.all<{ id: string; unit: string }>('SELECT id, unit FROM sets');
  expect(sets).toHaveLength(before + 5);
  expect(sets.every(({ id, unit }) => (unit === 'kg') === id.startsWith('fn-set-strong-'))).toBe(true);
  expect(await bring()).toMatchObject({ sets: 0, there: 5 });
  expect(await exportJson(test.db)).toContain('fn-set-strong-1');
});
