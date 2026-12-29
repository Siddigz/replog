import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../data/db';
import { openNodeDb } from '../data/nodeDb';
import { createChanges, keepReading, tellWrites } from './live';
import type { Changes } from './live';

describe('telling about writes', () => {
  let db: Db;
  let told: number;

  beforeEach(async () => {
    const changes = createChanges();
    db = tellWrites(openNodeDb(), changes.notify);
    await db.run('CREATE TABLE t (n INTEGER)');
    told = 0;
    changes.subscribe(() => { told++; });
  });

  it('tells about a write and not about a read', async () => {
    await db.all('SELECT * FROM t');
    expect(told).toBe(0);
    await db.run('INSERT INTO t VALUES (1)');
    expect(told).toBe(1);
  });

  it('tells once about a transaction, after it is saved', async () => {
    await db.transaction(async (tx) => {
      await tx.run('INSERT INTO t VALUES (1)');
      await tx.transaction((inner) => inner.run('INSERT INTO t VALUES (2)'));
      expect(told).toBe(0);
    });
    expect(told).toBe(1);
  });

  it('says nothing about a transaction that only reads or fails', async () => {
    await db.transaction((tx) => tx.all('SELECT * FROM t'));
    await expect(db.transaction(async (tx) => {
      await tx.run('INSERT INTO t VALUES (1)');
      throw new Error('no');
    })).rejects.toThrow('no');
    expect(told).toBe(0);
  });
});

describe('reading again after changes', () => {
  let changes: Changes;
  let reads: { resolve(value: string): void; reject(error: unknown): void }[];
  let shown: unknown[];
  let stop: () => void;
  let show: (inFront: boolean) => void;

  const settle = () => vi.advanceTimersByTimeAsync(100);

  beforeEach(() => {
    vi.useFakeTimers();
    changes = createChanges();
    reads = [];
    shown = [];
    ({ stop, show } = keepReading(
      changes,
      () => new Promise<string>((resolve, reject) => { reads.push({ resolve, reject }); }),
      { value: (value) => shown.push(value), error: (error) => shown.push(error.message) },
    ));
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it('reads at once', () => {
    expect(reads).toHaveLength(1);
  });

  it('reads once after a burst of writes', async () => {
    for (let i = 0; i < 5; i++) {
      changes.notify();
      await vi.advanceTimersByTimeAsync(5);
    }
    await settle();
    expect(reads).toHaveLength(2);
  });

  it('never shows an older read after a newer one', async () => {
    changes.notify();
    await settle();
    reads[1].resolve('new');
    await settle();
    reads[0].resolve('old');
    await settle();
    expect(shown).toEqual(['new']);
  });

  it('does not show an older failure after a newer value', async () => {
    changes.notify();
    await settle();
    reads[1].resolve('new');
    await settle();
    reads[0].reject(new Error('old'));
    await settle();
    expect(shown).toEqual(['new']);
  });

  it('shows nothing and reads nothing after it is stopped', async () => {
    changes.notify();
    stop();
    reads[0].resolve('late');
    await settle();
    changes.notify();
    await settle();
    expect(reads).toHaveLength(1);
    expect(shown).toEqual([]);
  });

  it('reads again after a failure', async () => {
    reads[0].reject('broken');
    await settle();
    changes.notify();
    await settle();
    reads[1].resolve('fine');
    await settle();
    expect(shown).toEqual(['broken', 'fine']);
  });

  it('behind another screen, reads again only when it is back in front', async () => {
    show(false);
    changes.notify();
    changes.notify();
    await settle();
    expect(reads).toHaveLength(1);
    show(true);
    expect(reads).toHaveLength(2);
  });

  it('does not read again when nothing changed behind another screen', async () => {
    show(false);
    show(true);
    await settle();
    expect(reads).toHaveLength(1);
  });

  it('keeps a change from just before another screen came in front', async () => {
    changes.notify();
    show(false);
    await settle();
    expect(reads).toHaveLength(1);
    show(true);
    expect(reads).toHaveLength(2);
  });
});
