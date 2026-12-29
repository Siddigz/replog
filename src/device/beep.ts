import { Vibration } from 'react-native';

/** Says that the rest is over. It only vibrates for now. */
export function beep(): void {
  Vibration.vibrate([0, 350, 150, 350]);
}
