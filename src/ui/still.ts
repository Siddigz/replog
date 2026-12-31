import { useState } from 'react';

/** Longer than between the two taps of a double tap. */
const REST = 350;

let screensUntil = 0;

/** For all screens under a sheet: the second tap of a double one that closed it lands on them. */
export const screens = {
  hold: () => { screensUntil = Date.now() + REST; },
  catcher: { onStartShouldSetResponderCapture: () => Date.now() < screensUntil },
};

/**
 * For buttons that move when one is tapped. After `hold` no tap counts for a moment, so that the second one of a double
 * tap does not land on what came under the finger. `catcher` goes on the View around what can move.
 */
export function useStill() {
  const [still] = useState(() => {
    let until = 0;
    return {
      hold: () => { until = Date.now() + REST; },
      catcher: { onStartShouldSetResponderCapture: () => Date.now() < until },
    };
  });
  return still;
}
