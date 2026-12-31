import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncResult } from './sync';
import { createSyncer } from './syncer';

const OK: SyncResult = { ok: true };
const fail = (reason: 'offline' | 'key' | 'old app' | 'old store' | 'server'): SyncResult => ({ ok: false, reason });

let starts: number[];
let running: number;
let answer: () => Promise<SyncResult>;
let syncer: ReturnType<typeof createSyncer>;

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** A sync that takes a time. */
const taking = (ms: number, result: SyncResult) => (): Promise<SyncResult> =>
  new Promise((resolve) => { setTimeout(() => resolve(result), ms); });

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  starts = [];
  running = 0;
  answer = async () => OK;
  syncer = createSyncer(async () => {
    starts.push(Date.now());
    expect(++running).toBe(1);
    try { return await answer(); } finally { running--; }
  }, { set: (work, ms) => setTimeout(work, ms), clear: (id) => clearTimeout(id as NodeJS.Timeout) });
});
afterEach(() => {
  syncer.stop();
  vi.useRealTimers();
});

describe('createSyncer', () => {
  it('syncs 2 s after the last change', async () => {
    syncer.changed();
    await wait(1500);
    syncer.changed();
    await wait(60_000);
    expect(starts).toEqual([3500]);
  });

  it('waits at most 10 s from the first change', async () => {
    for (let i = 0; i < 12; i++) {
      syncer.changed();
      await wait(1000);
    }
    await wait(60_000);
    // The changes at 10 and 11 s start a new wait.
    expect(starts).toEqual([10_000, 13_000]);
  });

  it('syncs at once on waking, which also covers earlier changes', async () => {
    syncer.changed();
    syncer.wake();
    await wait(60_000);
    expect(starts).toEqual([0]);
  });

  it('starts another after one during which something changed, never two at a time', async () => {
    answer = taking(5000, OK);
    syncer.wake();
    await wait(1000);
    syncer.changed();
    syncer.changed();
    await wait(60_000);
    expect(starts).toEqual([0, 5000]);
  });

  it.each(['offline', 'server'] as const)('tries again after %s, in 5 s doubling to 5 min', async (reason) => {
    answer = async () => fail(reason);
    syncer.wake();
    await wait(1_300_000);
    const gaps = starts.slice(1).map((at, i) => at - starts[i]);
    expect(gaps).toEqual([5000, 10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000, 300_000]);
  });

  it('starts from 5 s again after a success', async () => {
    answer = async () => (starts.length === 3 ? OK : fail('offline'));
    syncer.wake();
    await wait(15_000);
    expect(starts).toEqual([0, 5000, 15_000]);
    syncer.changed();
    await wait(7000);
    expect(starts.slice(3)).toEqual([17_000, 22_000]);
  });

  it('does not hammer when something changed during a failed one', async () => {
    answer = taking(1000, fail('offline'));
    syncer.wake();
    await wait(500);
    syncer.changed();
    await wait(5499);
    expect(starts).toEqual([0]);
    await wait(1);
    expect(starts).toEqual([0, 6000]);
  });

  it.each([fail('offline'), fail('key'), OK])('syncs again at once when woken during one that ends in %j', async (end) => {
    answer = taking(1000, end);
    syncer.wake();
    await wait(500);
    syncer.wake();
    await wait(500);
    expect(starts).toEqual([0, 1000]);
  });

  it.each(['key', 'old app', 'old store'] as const)('after %s only waking helps', async (reason) => {
    answer = taking(100, fail(reason));
    syncer.wake();
    await wait(50);
    syncer.changed();
    await wait(50);
    syncer.changed();
    await wait(1_000_000);
    expect(starts).toEqual([0]);
    answer = async () => OK;
    syncer.wake();
    await wait(0);
    syncer.changed();
    await wait(2000);
    expect(starts).toHaveLength(3);
  });

  it('tries again when syncing throws', async () => {
    answer = async () => { throw new Error('disk full'); };
    syncer.wake();
    await wait(5000);
    expect(starts).toEqual([0, 5000]);
  });

  it('syncs at once on leaving when something waits, since timers stand still then', async () => {
    syncer.leave();
    await wait(60_000);
    expect(starts).toEqual([]);
    syncer.changed();
    await wait(100);
    syncer.leave();
    syncer.leave();
    await wait(60_000);
    expect(starts).toEqual([60_100]);
  });

  it('leaves a retry alone on leaving', async () => {
    answer = async () => fail('offline');
    syncer.wake();
    await wait(100);
    syncer.leave();
    await wait(1000);
    expect(starts).toEqual([0]);
  });

  it('does nothing more once stopped', async () => {
    syncer.changed();
    syncer.stop();
    syncer.changed();
    syncer.wake();
    await wait(60_000);
    expect(starts).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does nothing more when stopped during a sync', async () => {
    answer = taking(100, fail('offline'));
    syncer.wake();
    syncer.changed();
    syncer.stop();
    await wait(1_000_000);
    expect(starts).toEqual([0]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
