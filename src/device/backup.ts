// The parts of the online backup that only a phone can do.
import { Share } from 'react-native';
import phone from '../../modules/phone';
import type { Db } from '../data/db';
import { createBackup, keyOf } from '../view/backup';
import type { Backup } from '../view/backup';

const KEY_BYTES = 32;

/** The release does not allow it, and Android would refuse it there too. */
export const allowsHttp = __DEV__;

function android() {
  if (!phone) throw new Error('There is no Android here');
  return phone;
}

// Without a name of its own, some network code would send the model of the phone.
const send = ((url: string, init: RequestInit) => fetch(url, {
  ...init, headers: { ...init.headers as Record<string, string>, 'User-Agent': 'RepLog' }, credentials: 'omit',
})) as typeof fetch;

export const openBackup = (db: Db, now: () => number, onReceived: () => void): Backup => createBackup({
  db, now, onReceived, fetch: send,
  timers: { set: (work, ms) => setTimeout(work, ms), clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) },
  makeKey: () => keyOf(android().randomHex(KEY_BYTES)),
});

/** What the store knows the key by. The key cannot be worked out from it. */
export const fingerprint = (key: string): string => android().sha256(key);

export const copyFingerprint = (text: string): void => android().copy('Fingerprint', text, false);
export const copyKey = (key: string): void => android().copy('Key', key, true);
export const shareFingerprint = async (text: string): Promise<void> => { await Share.share({ message: text }); };

/** Calls `onOnline` when the phone is online again. Gives back what ends it. */
export function watchOnline(onOnline: () => void): () => void {
  const listener = phone?.addListener('online', onOnline);
  return () => listener?.remove();
}
