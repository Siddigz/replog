import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import type { HiddenRow } from '../data/store';
import { addedText } from '../view/emptyWeight';
import { undoJoin } from '../view/joining';
import type { Joined } from '../view/joining';
import { useApp } from './app';
import type { App } from './app';
import type { Message } from './Toast';

/** Something that was done and can be undone. */
export interface Done { text: string; undo(): Promise<unknown> }

export const hiddenAt = (app: App, title: string, gymName: string, rows: HiddenRow[]): Done => (
  { text: `${title} hidden at ${gymName}`, undo: () => app.store.undoHide(rows) });

/** `onMachine` gets the machine to go on with after an Undo. Null when they were joined already. */
export function joinedWith(app: App, joined: Joined, onMachine: (id: string) => void): Done | null {
  const { name, undo } = joined;
  if (!undo) return null;
  return {
    text: undo.added ? `Joined with ${name}. ${addedText(undo.added)}` : `Joined with ${name}`,
    undo: async () => {
      await undoJoin(app.store, joined);
      onMachine(undo.from);
    },
  };
}

/**
 * Shows the message for something done, with Undo. When the exercise screen did something and closed, `show` gets its
 * message as soon as this screen is in front.
 */
export function useDone(show: (message: Message) => void): (done: Done) => void {
  const app = useApp();
  const tell = ({ text, undo }: Done) => show({
    text, onUndo: () => { undo().catch(() => show({ text: 'That did not work. Try again.' })); },
  });
  const latest = useRef(tell);
  useEffect(() => { latest.current = tell; });
  useFocusEffect(useCallback(() => {
    const done = app.justDone;
    app.justDone = null;
    if (done) latest.current(done);
  }, [app]));
  return tell;
}
