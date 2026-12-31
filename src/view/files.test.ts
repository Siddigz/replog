import { describe, expect, it } from 'vitest';
import { exportJson } from '../data/transfer';
import type { Preview } from '../data/transfer';
import { exportName, isDatabase, isOldExport, isTooLarge, lastExportText, noteExport, previewLines } from './files';
import { ZONE, at, openTestStore } from './testStore';

const bytes = (text: string) => new TextEncoder().encode(text);

it('tells a database from a text file by how it starts', () => {
  expect(isDatabase(bytes('SQLite format 3\0and more'))).toBe(true);
  expect(isDatabase(bytes('{"app":"replog"}'))).toBe(false);
  expect(isDatabase(bytes('SQLite'))).toBe(false);
  expect(isDatabase(bytes(''))).toBe(false);
});

it('names an export after its day', () => {
  expect(exportName('json', '2026-03-05')).toBe('replog-export-2026-03-05.json');
});

it('says when the last export was, by calendar days', async () => {
  const { db } = await openTestStore(at('2026-03-05 18:00'));
  const text = (time: string) => lastExportText(db, at(time), ZONE);
  expect(await text('2026-03-05 18:00')).toBe('Last export: never');
  await noteExport(db, at('2026-03-05 23:30'));
  expect(await text('2026-03-05 23:40')).toBe('Last export: today');
  expect(await text('2026-03-06 00:10')).toBe('Last export: yesterday');
  expect(await text('2026-03-17 08:00')).toBe('Last export: 12 days ago');
  // The clock was set back.
  expect(await text('2026-03-01 08:00')).toBe('Last export: today');
});

it('keeps that on this phone', async () => {
  const { db } = await openTestStore(at('2026-03-05 18:00'));
  await noteExport(db, 1);
  expect(await exportJson(db)).not.toContain('last_export');
});

it('removes an export a day after it was made, since another app can still read it', () => {
  const now = at('2026-03-05 18:00');
  const day = 24 * 60 * 60_000;
  expect(isOldExport(String(now), now)).toBe(false);
  expect(isOldExport(String(now - day), now)).toBe(false);
  expect(isOldExport(String(now - day - 1), now)).toBe(true);
  // The clock was wrong, or it is something else.
  expect(isOldExport(String(now + day + 1), now)).toBe(true);
  expect(isOldExport('replog-export-2026-03-05.json', now)).toBe(true);
});

describe('what a file would do', () => {
  const NOTHING: Preview = { added: {}, deleted: {}, updated: {}, stayDeleted: {} };

  it('says what it adds, changes and deletes', () => {
    expect(previewLines({
      added: { workouts: 1, sets: 1200, body_weights: 2, settings: 3, exercise_gyms: 9 }, updated: { sets: 1 }, deleted: { sets: 3, workouts: 1 }, stayDeleted: {},
    })).toEqual({ adds: ['1 workout', '1,200 sets', '2 body weights', 'Settings and lists'], also: ['Changes 1 thing already here', 'Deletes 1 workout, 3 sets'], stay: null });
    expect(previewLines({ ...NOTHING, deleted: { sets: 3 } })).toEqual({ adds: [], also: ['Deletes 3 sets'], stay: null });
    expect(previewLines(NOTHING)).toEqual({ adds: [], also: [], stay: null });
  });

  it('counts a machine taken out of a gym as a change', () => {
    expect(previewLines({ ...NOTHING, deleted: { machine_gyms: 1 }, updated: { gyms: 1 } }).also).toEqual(['Changes 2 things already here']);
  });

  it('says what stays deleted, of what the owner knows', () => {
    expect(previewLines({ ...NOTHING, stayDeleted: { sets: 2, gyms: 1, exercise_gyms: 4 } }).stay).toBe('3 things in this file were deleted here later. They stay deleted.');
    expect(previewLines({ ...NOTHING, stayDeleted: { sets: 1 } }).stay).toBe('1 thing in this file was deleted here later. It stays deleted.');
    expect(previewLines({ ...NOTHING, stayDeleted: { settings: 1 } }).stay).toBeNull();
  });
});

it('knows a file that is too large to be a backup', () => {
  expect(isTooLarge(20_000_000)).toBe(false);
  expect(isTooLarge(200_000_000)).toBe(true);
});
