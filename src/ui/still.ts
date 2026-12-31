import { useState } from 'react';
import { note } from '../device/trace';

// React Native has it, but does not say so in its types.
declare const performance: { now(): number };

/** Longer than between the two taps of a double tap. */
const REST = 350;

/** Longer, for a tap that was meant for a message that went away just before it. */
const AFTER_MESSAGE = 500;

function createStill(ms: number) {
  // Not by the clock of the phone, which can be set back.
  let until = 0;
  return {
    hold: () => { until = performance.now() + ms; },
    catcher: {
      onStartShouldSetResponderCapture() {
        const isHeld = performance.now() < until;
        if (isHeld) note({ what: 'tap', on: 'catcher' });
        return isHeld;
      },
    },
  };
}

/** For all screens under a sheet: the second tap of a double one that closed it lands on them. */
export const screens = createStill(REST);

/** For what is under a message and must not be pressed in place of its Undo. */
export const underMessage = createStill(AFTER_MESSAGE);

/**
 * For buttons that move when one is tapped. After `hold` no tap counts for a moment, so that the second one of a double
 * tap does not land on what came under the finger. `catcher` goes on the View around what can move.
 */
export function useStill() {
  const [still] = useState(() => createStill(REST));
  return still;
}
