import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChanges } from './live';
import type { Changes } from './live';
import { keepPlanning, sendNewest } from './planning';

let changes: Changes;
let work: ReturnType<typeof vi.fn<(pause: () => Promise<void>) => Promise<void>>>;

beforeEach(() => {
  vi.useFakeTimers();
  changes = createChanges();
  work = vi.fn<(pause: () => Promise<void>) => Promise<void>>().mockResolvedValue(undefined);
});
afterEach(() => { vi.useRealTimers(); });

describe('keepPlanning', () => {
  it('plans a while after opening, and once after a burst of changes', () => {
    keepPlanning(changes, work, true);
    vi.advanceTimersByTime(1499);
    expect(work).toHaveBeenCalledTimes(0);
    vi.advanceTimersByTime(1);
    expect(work).toHaveBeenCalledTimes(1);
    changes.notify();
    vi.advanceTimersByTime(1000);
    changes.notify();
    vi.advanceTimersByTime(1499);
    expect(work).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('plans at once when the phone is locked soon after a change, since timers then stand still', () => {
    const planning = keepPlanning(changes, work, true);
    vi.advanceTimersByTime(1500);
    changes.notify();
    planning.show(false);
    expect(work).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(5000);
    planning.show(true);
    vi.advanceTimersByTime(5000);
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('does nothing on locking when all is planned', () => {
    const planning = keepPlanning(changes, work, true);
    vi.advanceTimersByTime(1500);
    planning.show(false);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('leaves a change in the background until the app is opened', () => {
    const planning = keepPlanning(changes, work, false);
    changes.notify();
    planning.show(false);
    vi.advanceTimersByTime(5000);
    expect(work).toHaveBeenCalledTimes(0);
    planning.show(true);
    vi.advanceTimersByTime(1500);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('lets taps go first in a pause, but goes on at once when the app is left', async () => {
    let steps = 0;
    const planning = keepPlanning(changes, async (pause) => { for (; steps < 9; steps++) await pause(); }, true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(steps).toBe(0);
    await vi.advanceTimersToNextTimerAsync();
    expect(steps).toBeGreaterThan(0);
    expect(steps).toBeLessThan(9);
    planning.show(false);
    // No timer runs from here on.
    for (let i = 0; i < 50; i++) await Promise.resolve();
    expect(steps).toBe(9);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ends', () => {
    const planning = keepPlanning(changes, work, true);
    planning.stop();
    changes.notify();
    vi.advanceTimersByTime(5000);
    expect(work).toHaveBeenCalledTimes(0);
  });
});

describe('a plan that failed', () => {
  it('is made again when the app is opened, and not before', async () => {
    const planning = keepPlanning(changes, work, true);
    work.mockRejectedValueOnce(new Error('no'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(work).toHaveBeenCalledTimes(1);
    planning.show(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(work).toHaveBeenCalledTimes(2);
    planning.show(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('is made again when the app comes back after it failed in the background', async () => {
    const planning = keepPlanning(changes, work, true);
    work.mockRejectedValueOnce(new Error('no'));
    planning.show(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(work).toHaveBeenCalledTimes(1);
    planning.show(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(work).toHaveBeenCalledTimes(2);
  });
});

describe('sendNewest', () => {
  it('sends only the last plan when a set is logged during a pause and the app is left at once', async () => {
    let sets = 1;
    const sent: number[] = [];
    const plan = sendNewest({
      read: async (pause) => {
        const seen = sets;
        await pause();
        // The first one also takes longer.
        for (let i = 0; i < (seen === 1 ? 10 : 1); i++) await Promise.resolve();
        return { sets: seen };
      },
      send: async (made) => { sent.push(made.sets); },
    });
    const planning = keepPlanning(changes, plan, true);
    vi.advanceTimersByTime(1500);
    sets = 2;
    changes.notify();
    planning.show(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toEqual([2]);
  });

  it('sends the same plan once, and again when sending it failed', async () => {
    const send = vi.fn<(plan: number) => Promise<void>>().mockRejectedValueOnce(new Error('no')).mockResolvedValue(undefined);
    const plan = sendNewest({ read: async () => 1, send });
    await expect(plan(async () => {})).rejects.toThrow('no');
    await plan(async () => {});
    await plan(async () => {});
    expect(send).toHaveBeenCalledTimes(2);
  });
});
