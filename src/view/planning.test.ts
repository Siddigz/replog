import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChanges } from './live';
import type { Changes } from './live';
import { keepPlanning } from './planning';

let changes: Changes;
let work: ReturnType<typeof vi.fn<(pause: () => Promise<void>) => void>>;

beforeEach(() => {
  vi.useFakeTimers();
  changes = createChanges();
  work = vi.fn<(pause: () => Promise<void>) => void>();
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
    const planning = keepPlanning(changes, (pause) => {
      void (async () => { for (; steps < 9; steps++) await pause(); })();
    }, true);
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
