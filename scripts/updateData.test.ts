import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openNodeDb } from '../src/data/nodeDb';
import { migrate } from '../src/data/schema';
import { exportJson } from '../src/data/transfer';
import { fill, lost } from './updateData';

let folder: string;
let db: DatabaseSync;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'replog-update-'));
  await migrate(openNodeDb(join(folder, 'replog.db')));
  db = new DatabaseSync(join(folder, 'replog.db'));
});
afterEach(() => {
  db.close();
  rmSync(folder, { recursive: true });
});

it('puts in some hundred sets that the app can read, and finds them all', async () => {
  expect(lost(db).length).toBeGreaterThan(400);
  expect(fill(db)).toBeGreaterThan(400);
  expect(lost(db)).toEqual([]);
  expect(await exportJson(openNodeDb(join(folder, 'replog.db')))).toContain('try-59-7');
});

it('names what an update lost or changed', () => {
  fill(db);
  db.exec("DELETE FROM sets WHERE id = 'try-3-1'; UPDATE sets SET weight = 1 WHERE id = 'try-4-0'; UPDATE workouts SET deleted = 1 WHERE id = 'try-5'");
  expect(lost(db)).toEqual(['workouts try-5', 'sets try-3-1', 'sets try-4-0']);
});
