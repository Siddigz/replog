import { useSafeAreaInsets } from 'react-native-safe-area-context';

// The line for gestures takes 24 or less, and the three buttons 48.
const TALLEST_LINE = 32;

/**
 * How much of the bottom belongs to Android's buttons, where nothing may show through, and how much space to leave below
 * the last thing on a scrolling page. With gestures there are no buttons, and the page goes on under the thin line.
 */
export function useNavigationBar(): { buttons: number; space: number } {
  const { bottom } = useSafeAreaInsets();
  return bottom > TALLEST_LINE ? { buttons: bottom, space: 0 } : { buttons: 0, space: bottom };
}
