import { useCallback, useState } from 'react';
import { HOME } from '../core/home';
import { undoMove } from '../view/gyms';
import type { Moved } from '../view/gyms';
import { useApp } from './app';
import { useArrival } from './arrival';
import { sheets } from './Sheet';
import { Toast } from './Toast';
import type { Message } from './Toast';

/** Looks where the owner is, and says when the workout in progress went to another gym by itself. */
export function ArrivalLink() {
  const app = useApp();
  const [message, setMessage] = useState<Message | null>(null);
  const tell = useCallback(async (moved: Moved) => {
    const gym = await app.store.get<{ name: string }>('gyms', moved.to).catch(() => null);
    // The message and its Undo would be under a sheet.
    await sheets.closed();
    setMessage({
      text: `Workout moved to ${gym?.name ?? HOME.name}`,
      onUndo: () => { undoMove(app.store, moved, app.now()).catch(() => setMessage({ text: 'That did not work. Try again.' })); },
    });
  }, [app]);
  useArrival(app, tell);
  return <Toast message={message} onDone={() => setMessage(null)} />;
}
