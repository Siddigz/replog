// Files that the owner chooses to import, and those that go out.
import { getDocumentAsync } from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { openDatabaseAsync } from 'expo-sqlite';
import phone from '../../modules/phone';
import type { Db, SqlValue } from '../data/db';
import { createDb } from '../data/queue';
import { BadBackupError } from '../data/transfer';
import { isDatabase, isOldExport, isTooLarge } from '../view/files';

// Where Expo puts the copy of what was chosen, where a database is opened, and where exports wait for the other app, each in a folder of its own.
const PICKED = 'DocumentPicker';
const OPENED = 'import';
const EXPORTED = 'export';
const START_BYTES = 16;

const folder = (name: string) => new Directory(Paths.cache, name);
const plainPath = (uri: string) => decodeURIComponent(new URL(uri).pathname);

function remove(name: string): void {
  const held = folder(name);
  if (held.exists) held.delete();
}

function removeCopies(): void {
  remove(PICKED);
  remove(OPENED);
}

let isStarted = false;

/** Removes, once when the app starts, the exports from more than a day ago and what is left of an import that Android cut short. */
export function removeLeftovers(now: number): void {
  if (isStarted) return;
  isStarted = true;
  removeCopies();
  const exports = folder(EXPORTED);
  if (!exports.exists) return;
  for (const held of exports.list()) if (isOldExport(held.name, now)) held.delete();
}

async function startOf(file: File): Promise<Uint8Array> {
  const handle = file.open();
  try {
    return await handle.readBytes(START_BYTES);
  } finally {
    handle.close();
  }
}

export interface Reader<T> { database(source: Db): Promise<T>; text(text: string): Promise<T> }

let isReading = false;

/**
 * Lets the owner choose a file, and reads a copy of it that is always removed after. Null when none was chosen, or while
 * another one is still read. The file itself is never opened for writing.
 */
export async function readChosen<T>({ database, text }: Reader<T>): Promise<T | null> {
  if (isReading) return null;
  isReading = true;
  try {
    const { assets } = await getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (!assets) return null;
    const picked = new File(assets[0].uri);
    if (isTooLarge(picked.size)) throw new BadBackupError('This file is too large to be a backup.');
    if (!isDatabase(await startOf(picked))) return await text(await picked.text());

    // In a folder of its own, since SQLite can put files beside it.
    const own = folder(OPENED);
    own.create({ intermediates: true, idempotent: true });
    const copy = new File(own, 'source.db');
    await picked.move(copy, { overwrite: true });
    const sqlite = await openDatabaseAsync('source.db', { useNewConnection: true }, plainPath(own.uri));
    try {
      await sqlite.execAsync('PRAGMA query_only = 1');
      return await database(createDb({
        async run(sql, params) { await sqlite.runAsync(sql, params); },
        all: <Row>(sql: string, params: SqlValue[]) => sqlite.getAllAsync<Row>(sql, params),
      }));
    } finally {
      await sqlite.closeAsync();
    }
  } finally {
    isReading = false;
    removeCopies();
  }
}

/** Writes a file for another app, and gives its address. It stays for a day, since that app can read it later. */
export async function writeExport(name: string, text: string, now: number): Promise<string> {
  const own = new Directory(folder(EXPORTED), String(now));
  own.create({ intermediates: true, idempotent: true });
  const file = new File(own, name);
  await file.write(text);
  return file.contentUri;
}

/** Gives it to an app that the owner chooses, such as the one that saves files. False when none was chosen. It can take long to answer. */
export async function shareFile(uri: string, name: string, mimeType: string): Promise<boolean> {
  if (!phone) throw new Error('There is no Android here');
  return phone.share(uri, mimeType, name);
}
