import { useState } from 'react';
import { note } from '../device/trace';
import { createLostTaps } from '../view/lostTaps';

/** For the View around everything: notes a tap that nothing in it took. */
export function useLostTaps() {
  const [taps] = useState(() => createLostTaps(() => note({ what: 'tap', on: 'nothing' })));
  return taps;
}
