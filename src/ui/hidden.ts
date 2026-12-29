import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { useApp } from './app';
import type { Hidden } from './app';
import type { Message } from './Toast';

/**
 * The message after "Not at this gym", with Undo. When the exercise screen hid something and closed, `show` gets its
 * message as soon as this screen is in front.
 */
export function useHidden(show: (message: Message) => void): (hidden: Hidden) => void {
  const app = useApp();
  const tell = ({ title, gymName, rows }: Hidden) => show({
    text: `${title} hidden at ${gymName}`,
    onUndo: () => { app.store.undoHide(rows).catch(() => show({ text: 'That did not work. Try again.' })); },
  });
  const latest = useRef(tell);
  useEffect(() => { latest.current = tell; });
  useFocusEffect(useCallback(() => {
    const hidden = app.justHidden;
    app.justHidden = null;
    if (hidden) latest.current(hidden);
  }, [app]));
  return tell;
}
