import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, AppState } from 'react-native';
import { asked, closed, NONE_SWIPED, swipe } from '../view/swipes';
import type { Swipes } from '../view/swipes';

export interface Swiping {
  swipes: Swipes;
  /** How many exercises to read. */
  asked: number;
  /** Animations are switched off, so things only change. */
  isStill: boolean;
  swipe(id: string): void;
  closed(id: string): void;
  /** Brings all of them back. */
  clear(): void;
}

/** The suggestions swiped away, until the screen is left, covered by another one or no longer in front. */
export function useSwipes(): Swiping {
  const [swipes, setSwipes] = useState(NONE_SWIPED);
  const [isStill, setStill] = useState(false);
  const clear = useCallback(() => setSwipes(NONE_SWIPED), []);

  useFocusEffect(useCallback(() => clear, [clear]));
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => { if (state === 'background') clear(); });
    return () => listener.remove();
  }, [clear]);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill, () => {});
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => listener.remove();
  }, []);

  return {
    swipes, asked: asked(swipes), isStill, clear,
    swipe: (id) => setSwipes((before) => (isStill ? closed(swipe(before, id), id) : swipe(before, id))),
    closed: (id) => setSwipes((before) => closed(before, id)),
  };
}
