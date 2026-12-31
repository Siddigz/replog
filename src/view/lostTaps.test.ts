import { expect, it, vi } from 'vitest';
import { createLostTaps } from './lostTaps';

const touch = (pageX: number, pageY: number, timestamp: number) => ({ nativeEvent: { pageX, pageY, timestamp } });

function open() {
  const lost = vi.fn();
  return { lost, taps: createLostTaps(lost) };
}

it('notes a tap that nothing took, and takes none itself', () => {
  const { lost, taps } = open();
  expect(taps.onStartShouldSetResponder(touch(100, 100, 0))).toBe(false);
  expect(lost).not.toHaveBeenCalled();
  taps.onTouchEnd(touch(106, 107, 499));
  expect(lost.mock.calls).toEqual([[{ x: 100, y: 100 }]]);
});

it('leaves out a held finger and a scroll', () => {
  const { lost, taps } = open();
  taps.onStartShouldSetResponder(touch(100, 100, 0));
  taps.onTouchEnd(touch(100, 100, 500));
  taps.onStartShouldSetResponder(touch(100, 100, 1000));
  taps.onTouchEnd(touch(100, 110, 1050));
  taps.onStartShouldSetResponder(touch(100, 100, 2000));
  taps.onTouchCancel();
  taps.onTouchEnd(touch(100, 100, 2050));
  expect(lost).not.toHaveBeenCalled();
});

it('leaves out a tap that something took, also after a lost one', () => {
  const { lost, taps } = open();
  // It is then never asked, and only sees the end.
  taps.onTouchEnd(touch(100, 100, 50));
  expect(lost).not.toHaveBeenCalled();
  taps.onStartShouldSetResponder(touch(100, 100, 1000));
  taps.onTouchEnd(touch(100, 100, 1050));
  taps.onTouchEnd(touch(100, 100, 1100));
  expect(lost).toHaveBeenCalledTimes(1);
});
