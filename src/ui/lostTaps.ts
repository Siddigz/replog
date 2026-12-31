import { useState } from 'react';
import { Dimensions } from 'react-native';
import type { ViewInstance } from 'react-native';
import { note, noteAt } from '../device/trace';
import { createLostTaps } from '../view/lostTaps';

/** The settings buttons that are drawn, the last one in front. */
const settingsButtons = new Set<ViewInstance>();

/** The `ref` of a settings button. */
export function settingsButton(view: ViewInstance | null) {
  if (!view) return;
  settingsButtons.add(view);
  return () => { settingsButtons.delete(view); };
}

/** For the View around everything: notes a tap that nothing in it took, with what the phone finds there. */
export function useLostTaps() {
  const [taps] = useState(() => createLostTaps((at) => {
    note({ what: 'tap', on: 'nothing', at, screen: Dimensions.get('window') });
    noteAt(at);
    [...settingsButtons].at(-1)?.measureInWindow((x, y, width, height) => note({ what: 'settings button', at: { x, y }, size: { width, height } }));
  }));
  return taps;
}
