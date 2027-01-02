// How far an import from another app is, as kept in `local`, so on this phone only.
import type { Db } from './db';

/** The keys of the answers for each app. */
export const ANSWERS = { fitnotes: 'fitnotes', strong: 'import_strong', hevy: 'import_hevy' };

// For Settings, which does not have the file: the rows by which to tell what is imported. So it is right also after an import
// was removed there.
export const PROGRESS = 'import_progress';
/** `rest` are those that "Import the rest" brings or brought. */
export interface Progress { total: number; rest: string[] }

/** How far the last file is, or null when none was begun with this version. */
export async function readProgress(db: Db): Promise<{ imported: number; total: number; left: number } | null> {
  const [row] = await db.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [PROGRESS]);
  if (!row) return null;
  const { total, rest } = JSON.parse(row.value) as Progress;
  const ids = JSON.stringify(rest);
  const { length: imported } = await db.all(
    `SELECT id FROM sets WHERE id IN (SELECT value FROM json_each(?))
     UNION ALL SELECT id FROM body_weights WHERE id IN (SELECT value FROM json_each(?))`, [ids, ids]);
  return { imported, total, left: rest.length - imported };
}

/**
 * Whether no exercise is left to import, body weights aside, so that the imported workouts are as large as they were. False when that is not known: after a
 * restore, with an import of an older version, or after files of two apps, as only the last one is kept. Then the workouts logged
 * here are enough to go by after a week or two, while half imported ones would say something wrong for months.
 */
export async function isImportWhole(db: Db): Promise<boolean> {
  const answered = await db.all('SELECT 1 FROM local WHERE key IN (?, ?, ?)', Object.values(ANSWERS));
  const [row] = await db.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [PROGRESS]);
  if (answered.length > 1 || !row) return false;
  const left = await db.all(
    `SELECT 1 FROM json_each(?) WHERE value NOT GLOB 'fn-bw-*' AND value NOT IN (SELECT id FROM sets) LIMIT 1`, [JSON.stringify((JSON.parse(row.value) as Progress).rest)]);
  return left.length === 0;
}
