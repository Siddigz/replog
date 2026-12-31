// The online backup of this phone: whether it is on, when it runs, and what the owner can do with it.
import type { CopyInfo } from '../../server/src/shared';
import type { Db } from '../data/db';
import { SyncError, backupStatus, checkKey, findStore, listCopies, restoreCopy, syncNow } from '../data/sync';
import type { Reason, SyncDeps, SyncResult } from '../data/sync';
import { createSyncer } from '../data/syncer';
import type { Timers } from '../data/syncer';

// In the table `local`, which no export and no request has.
const ON = 'backup_on';
const ADDRESS = 'backup_address';
const KEY = 'backup_key';
const TYPED = 'backup_typed';
/** Each key that was ever sent, with the address it went to. */
const SENT = 'backup_sent';

/** How long a check waits for answers, in ms. Somebody is looking at it. */
const PATIENCE = 15_000;

export interface BackupState {
  isOn: boolean;
  /** It was on before, on this phone. */
  wasOn: boolean;
  isRunning: boolean;
  lastBackup: number | null;
  /** How many changes are not sent yet. */
  waiting: number;
  /** One of them has waited for a week. */
  warn: boolean;
  /** Why the last try did not work. */
  problem: Reason | null;
}

/** `used key`: it went to another address before, where somebody else could have it from. */
export type Missing = NonNullable<Awaited<ReturnType<typeof checkKey>>> | 'used key';

export interface Backup {
  /** Tells when a backup starts or ends, and when it is turned on or off. `turn` is another number each time. */
  subscribe(listener: () => void): () => void;
  turn(): number;
  /** Once, when the app starts. */
  start(): Promise<void>;
  changed(): void;
  /** The app was opened or is online again, or the owner wants a backup now. */
  wake(): void;
  leave(): void;
  read(): Promise<BackupState>;
  /** The key of this phone, made when it is first asked for. */
  key(): Promise<string>;
  /** Another key in its place, which the store does not know yet. */
  replaceKey(): Promise<string>;
  /** What is still missing, or null. It sends no data, and the key only to an online store. */
  check(address: string, key: string): Promise<Missing | null>;
  turnOn(address: string, key: string): Promise<void>;
  /** What was sent stays online, and the key and the address stay here. */
  turnOff(): Promise<void>;
  /** The address in use, or what was typed so far. */
  address(): Promise<string | null>;
  keepTyped(address: string): Promise<void>;
  copies(): Promise<CopyInfo[]>;
  /** Tells how many rows came back. */
  bringBack(copyId: number): Promise<number>;
  /** For an import or a restore of a file: no backup runs meanwhile. One that does is ended, and goes on later. */
  alone<T>(work: () => Promise<T>): Promise<T>;
}

interface Deps {
  /** Not the one that tells about writes: each backup would start the next one. */
  db: Db;
  fetch: typeof fetch;
  now(): number;
  timers: Timers;
  makeKey(): string;
  /** Rows of another device changed something here. */
  onReceived(): void;
}

export function createBackup({ db, fetch, now, timers, makeKey, onReceived }: Deps): Backup {
  const listeners = new Set<() => void>();
  let turn = 0;
  let isOn = false;
  // Kept here, so that reading it never waits for an import.
  let key: string | null = null;
  let isLoaded = false;
  let loading: Promise<void> | null = null;
  let isRunning = false;
  let problem: Reason | null = null;
  let running: AbortController | null = null;
  let last: Promise<unknown> = Promise.resolve();

  const tell = () => {
    turn++;
    listeners.forEach((listener) => listener());
  };
  /** One at a time. */
  const queue = <T>(work: () => Promise<T>): Promise<T> => {
    const result = last.then(work);
    last = result.catch(() => {});
    return result;
  };
  const alone = <T>(work: () => Promise<T>): Promise<T> => {
    running?.abort();
    return queue(work);
  };

  const get = async (key: string): Promise<string | null> =>
    (await db.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [key]))[0]?.value ?? null;
  const set = (on: Db, key: string, value: string): Promise<void> =>
    on.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [key, value]);
  const own = async (): Promise<SyncDeps> => ({ fetch, now, onReceived, url: await get(ADDRESS) ?? '', key: await get(KEY) ?? '' });

  const syncer = createSyncer(() => queue(async (): Promise<SyncResult> => {
    if (!isOn) return { ok: true };
    const stop = new AbortController();
    running = stop;
    isRunning = true;
    tell();
    try {
      const result = await syncNow(db, { ...await own(), signal: stop.signal });
      if (!stop.signal.aborted) problem = result.ok ? null : result.reason;
      return result;
    } catch (error) {
      problem = 'server';
      throw error;
    } finally {
      running = null;
      isRunning = false;
      tell();
    }
  }), timers);

  /** Until this has worked it is not known whether it is on. */
  const load = (): Promise<void> => loading ??= (async () => {
    [isOn, key] = [await get(ON) === '1', await get(KEY)];
    isLoaded = true;
  })().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  const wake = () => {
    if (!isLoaded) {
      load().then(() => {
        tell();
        wake();
      }, () => {});
    } else if (isOn) {
      syncer.wake();
    }
  };
  const saveNewKey = async (): Promise<string> => {
    const made = makeKey();
    await set(db, KEY, made);
    key = made;
    return made;
  };
  let making: Promise<string> | null = null;

  /** A key goes to one address only. Noted before it is sent, since what is sent cannot be taken back. */
  const mayGoTo = (address: string, key: string): Promise<boolean> => db.transaction(async (tx) => {
    const [row] = await tx.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [SENT]);
    const sent = JSON.parse(row?.value ?? '{}') as Record<string, string>;
    if (sent[key] !== undefined) return sent[key] === address;
    await set(tx, SENT, JSON.stringify({ ...sent, [key]: address }));
    return true;
  });

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    turn: () => turn,
    async start() {
      await load();
      tell();
      wake();
    },
    changed() { if (isOn) syncer.changed(); },
    wake,
    leave() { if (isOn) syncer.leave(); },
    async read() {
      await load();
      const { lastBackup, waiting, warn } = await backupStatus(db, now());
      return { isOn, wasOn: await get(ADDRESS) !== null, isRunning, lastBackup, waiting, warn: isOn && warn, problem: isOn ? problem : null };
    },
    async key() {
      await load();
      return key ?? (making ??= saveNewKey().finally(() => { making = null; }));
    },
    replaceKey: saveNewKey,
    async check(address, key) {
      const stop = new AbortController();
      const timer = timers.set(() => stop.abort(), PATIENCE);
      try {
        const store = { fetch, url: address, signal: stop.signal };
        const missing = await findStore(store);
        if (missing) return missing;
        if (!await mayGoTo(address, key)) return 'used key';
        return await checkKey({ ...store, now, key });
      } finally {
        timers.clear(timer);
      }
    },
    async turnOn(address, use) {
      await load();
      await alone(() => db.transaction(async (tx) => {
        await set(tx, KEY, use);
        await set(tx, ADDRESS, address);
        await set(tx, ON, '1');
        await tx.run('DELETE FROM local WHERE key = ?', [TYPED]);
      }));
      key = use;
      isOn = true;
      problem = null;
      tell();
      wake();
    },
    async turnOff() {
      await load();
      await alone(() => set(db, ON, '0'));
      isOn = false;
      tell();
    },
    address: async () => await get(TYPED) ?? await get(ADDRESS),
    keepTyped: (address) => set(db, TYPED, address),
    copies: async () => listCopies(await own()),
    async bringBack(copyId) {
      const count = await alone(async () => restoreCopy(db, await own(), copyId));
      if (count > 0) onReceived();
      // They still have to be sent.
      wake();
      return count;
    },
    alone,
  };
}

/** What was typed or pasted as the start of an address, or null when it is none. Without https only in a test build. */
export function storeAddress(text: string, isTest: boolean): string | null {
  const [, scheme = 'https://', host] = /^\s*(https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z0-9-]+(?::\d{1,5})?)(?:\/\S*)?\s*$/i.exec(text) ?? [];
  if (!host || (scheme.toLowerCase() !== 'https://' && !isTest)) return null;
  return `${scheme}${host}`.toLowerCase();
}

/** The key as it is, without what a copy can bring along, or null when it is none. */
export function readKey(text: string): string | null {
  const key = text.replace(/\s/g, '').toLowerCase();
  return /^replog-[0-9a-f]{64}$/.test(key) ? key : null;
}

/** A key can be told from its fingerprint, so that the script on the computer notices when the wrong one is pasted. */
export const keyOf = (hex: string): string => `replog-${hex}`;

export const reasonOf = (error: unknown): Reason => (error instanceof SyncError ? error.reason : 'server');
