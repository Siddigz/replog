import { useState } from 'react';
import type { GestureResponderEvent } from 'react-native';
import { note } from '../device/trace';

// Longer or further is a scroll or a held finger.
const TAP_MS = 500;
const TAP_DP = 10;

/** For the View around everything: notes a tap that nothing in it took. It takes none itself. */
export function useLostTaps() {
  const [taps] = useState(() => {
    let start: { x: number; y: number; at: number } | null = null;
    return {
      // Asked only when nothing further in wanted the tap.
      onStartShouldSetResponder({ nativeEvent: { pageX, pageY, timestamp } }: GestureResponderEvent) {
        start = { x: pageX, y: pageY, at: timestamp };
        return false;
      },
      onTouchEnd({ nativeEvent: { pageX, pageY, timestamp } }: GestureResponderEvent) {
        const from = start;
        start = null;
        if (from && timestamp - from.at < TAP_MS && Math.hypot(pageX - from.x, pageY - from.y) < TAP_DP) note({ what: 'tap', on: 'nothing' });
      },
      onTouchCancel() { start = null; },
    };
  });
  return taps;
}
