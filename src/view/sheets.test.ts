import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSheets } from './sheets';

describe('leaving the sheets that are open', () => {
  let sheets: ReturnType<typeof createSheets>;
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  beforeEach(() => {
    vi.useFakeTimers();
    sheets = createSheets();
    return () => { vi.useRealTimers(); };
  });

  /** One that closes as soon as it is asked to and `may`. */
  function open(may = () => true) {
    const close = vi.fn(() => { if (may()) remove(); });
    const remove = sheets.add(close);
    return { close, remove };
  }

  it('knows how many there are', () => {
    expect(sheets.count()).toBe(0);
    const { remove } = open();
    open();
    expect(sheets.count()).toBe(2);
    remove();
    expect(sheets.count()).toBe(1);
  });

  it('without one, there is nothing to wait for', async () => {
    const then = vi.fn();
    void sheets.leave().then(then);
    await wait(0);
    expect(then).toHaveBeenCalledWith(true);
  });

  it('waits for the last one to close, and closes none', async () => {
    const { close, remove } = open();
    const then = vi.fn();
    void sheets.closed().then(then);
    await wait(10_000);
    expect(then).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    remove();
    await wait(100);
    expect(then).toHaveBeenCalledTimes(1);
  });

  it('closes it, and only then goes on', async () => {
    const { close } = open();
    const then = vi.fn();
    void sheets.leave().then(then);
    expect(close).toHaveBeenCalledTimes(1);
    expect(then).not.toHaveBeenCalled();
    await wait(400);
    expect(then).toHaveBeenCalledWith(true);
  });

  it('closes the one that shows in its place too', async () => {
    let second: ReturnType<typeof open> | undefined;
    const remove = sheets.add(() => {
      remove();
      second = open();
    });
    const then = vi.fn();
    void sheets.leave().then(then);
    await wait(1000);
    expect(second?.close).toHaveBeenCalled();
    expect(then).toHaveBeenCalledWith(true);
  });

  it('asks again while an answer is being saved, and stays where it is when that takes long', async () => {
    let isBusy = true;
    open(() => !isBusy);
    const then = vi.fn();
    void sheets.leave().then(then);
    await wait(500);
    isBusy = false;
    await wait(400);
    expect(then).toHaveBeenCalledWith(true);

    open(() => false);
    void sheets.leave().then(then);
    await wait(5000);
    expect(then).toHaveBeenLastCalledWith(false);
  });

  it('leaves one open whose saving fails meanwhile, so that this is seen, until it is asked anew', async () => {
    let isBusy = true;
    const { close } = open(() => !isBusy);
    const then = vi.fn();
    void sheets.leave().then(then);
    await wait(250);
    const asked = close.mock.calls.length;
    isBusy = false;
    sheets.failed();
    await wait(1000);
    expect(then).toHaveBeenCalledWith(false);
    expect(close).toHaveBeenCalledTimes(asked);

    void sheets.leave().then(then);
    await wait(200);
    expect(then).toHaveBeenLastCalledWith(true);
  });
});
