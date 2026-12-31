// Decides when to sync: soon after a change, at once when the app opens, and again after a failure.
import type { SyncResult } from './sync';

const QUIET = 2_000;                             // ms after the last change
const LONGEST_WAIT = 10_000;                     // ms after the first change
const FIRST_RETRY = 5_000;
const LONGEST_RETRY = 300_000;

export interface Timers { set(work: () => void, ms: number): unknown; clear(id: unknown): void }

export interface Syncer {
  /** Something was saved. */
  changed(): void;
  /** The app was opened, or is back online. */
  wake(): void;
  /** The app goes to the background, where timers stand still. */
  leave(): void;
  stop(): void;
}

export function createSyncer(sync: () => Promise<SyncResult>, timers: Timers): Syncer {
  const pending = new Map<'quiet' | 'longest' | 'retry', unknown>();
  let running = false;
  let stopped = false;
  let blocked = false;                           // until the owner does something about the key, the app or the store
  let changedMeanwhile = false;
  let wokenMeanwhile = false;
  let retryIn = FIRST_RETRY;

  function schedule(name: 'quiet' | 'longest' | 'retry', ms: number): void {
    if (pending.has(name)) timers.clear(pending.get(name));
    pending.set(name, timers.set(() => { void run(); }, ms));
  }

  function clearAll(): void {
    for (const id of pending.values()) timers.clear(id);
    pending.clear();
  }

  async function run(): Promise<void> {
    clearAll();
    running = true;
    changedMeanwhile = false;
    wokenMeanwhile = false;
    let result: SyncResult;
    try {
      result = await sync();
    } catch {
      result = { ok: false, reason: 'server' };  // such as a full disk, which may pass
    }
    running = false;
    if (stopped) return;

    blocked = !result.ok && ['key', 'old app', 'old store'].includes(result.reason);
    if (result.ok) retryIn = FIRST_RETRY;
    if (wokenMeanwhile || (result.ok && changedMeanwhile)) {
      void run();
    } else if (!result.ok && !blocked) {
      schedule('retry', retryIn);
      retryIn = Math.min(retryIn * 2, LONGEST_RETRY);
    }
  }

  return {
    changed() {
      if (stopped) return;
      if (running) {
        changedMeanwhile = true;
      } else if (!blocked) {
        schedule('quiet', QUIET);
        if (!pending.has('longest')) schedule('longest', LONGEST_WAIT);
      }
    },
    wake() {
      if (stopped) return;
      retryIn = FIRST_RETRY;
      if (running) wokenMeanwhile = true;
      else void run();
    },
    leave() {
      if (pending.has('quiet')) void run();
    },
    stop() {
      stopped = true;
      clearAll();
    },
  };
}
