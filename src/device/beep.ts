import { Vibration } from 'react-native';

/** Says that the rest is over when the phone does not count it, see rest.ts. It only vibrates. */
export function beep(): void {
  Vibration.vibrate([0, 350, 150, 350]);
}
