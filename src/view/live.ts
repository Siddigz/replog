// Keeps what is on screen the same as what is saved. The hook that uses this is in src/ui/live.ts.
import type { Db } from '../data/db';

export interface Changes {
  /** Gives back what ends it. */
  subscribe(listener: () => void): () => void;
  notify(): void;
}

export function createChanges(): Changes {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    notify: () => listeners.forEach((listener) => listener()),
  };
}

/** The same database, calling `changed` after each write is saved. A transaction counts as one write. */
export function tellWrites(db: Db, changed: () => void): Db {
  return {
    all: db.all,
    async run(sql, params) {
      await db.run(sql, params);
      changed();
    },
    async transaction(work) {
      let wrote = false;
      const result = await db.transaction((tx) => work(tellWrites(tx, () => { wrote = true; })));
      if (wrote) changed();
      return result;
    },
  };
}

const BURST_MS = 20;

/**
 * Reads at once, and again after every burst of changes, until `stop`. After `show(false)`, for a screen behind another
 * one, changes wait for `show(true)`, so that they do not hold up the screen in front.
 */
export function keepReading<T>(
  changes: Changes, read: () => Promise<T>, result: { value(value: T): void; error(error: Error): void },
): { stop(): void; show(inFront: boolean): void } {
  let started = 0;
  let shown = 0;
  let stopped = false;
  let isInFront = true;
  let isOld = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function start(): Promise<void> {
    const turn = ++started;
    isOld = false;
    // A slow read must not replace the result of one that started later.
    const isNews = () => {
      if (stopped || turn < shown) return false;
      shown = turn;
      return true;
    };
    try {
      const value = await read();
      if (isNews()) result.value(value);
    } catch (error) {
      if (isNews()) result.error(error instanceof Error ? error : new Error(String(error)));
    }
  }

  const unsubscribe = changes.subscribe(() => {
    isOld = true;
    clearTimeout(timer);
    if (isInFront) timer = setTimeout(() => { void start(); }, BURST_MS);
  });
  void start();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      unsubscribe();
    },
    show(inFront) {
      isInFront = inFront;
      clearTimeout(timer);
      if (inFront && isOld) void start();
    },
  };
}
