// Longer or further is a scroll or a held finger.
const TAP_MS = 500;
const TAP_DP = 10;

interface Place { x: number; y: number }
interface Touch { nativeEvent: { pageX: number; pageY: number; timestamp: number } }

/** For the View around everything: calls `lost` with the place of a tap that nothing in it took. It takes none itself. */
export function createLostTaps(lost: (at: Place) => void) {
  let start: Touch['nativeEvent'] | null = null;
  return {
    // Asked only when nothing further in wanted the tap.
    onStartShouldSetResponder({ nativeEvent: { pageX, pageY, timestamp } }: Touch): boolean {
      start = { pageX, pageY, timestamp };
      return false;
    },
    onTouchEnd({ nativeEvent: { pageX, pageY, timestamp } }: Touch): void {
      const from = start;
      start = null;
      if (from && timestamp - from.timestamp < TAP_MS && Math.hypot(pageX - from.pageX, pageY - from.pageY) < TAP_DP) lost({ x: from.pageX, y: from.pageY });
    },
    onTouchCancel(): void { start = null; },
  };
}
