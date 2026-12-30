import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';
import { toLocal } from '../core/dates';
import { askForNotifications, notificationsOn, remindersOn } from '../device/notifications';
import { planReminders, quietUntil, remindAt } from '../device/reminders';
import { keepPlanning } from '../view/planning';
import type { Pause } from '../view/planning';
import { readOnce, readReminderPlan, setTold, timeText, wasTold } from '../view/reminders';
import { useApp } from './app';
import { Toast } from './Toast';
import type { Message } from './Toast';

const HOUR_MS = 3_600_000;

interface Phone {
  /** Asks to allow notifications, only the first time. */
  askOnce(): Promise<void>;
  /** Gives the time, such as "6:42 pm", or null when notifications are off. */
  remindInOneHour(): Promise<string | null>;
}

const PhoneContext = createContext<Phone | null>(null);

export function usePhone(): Phone {
  const phone = useContext(PhoneContext);
  if (!phone) throw new Error('usePhone is used outside the app');
  return phone;
}

/** Keeps the reminders of the phone up to date, and asks to allow them. */
export function PhoneProvider({ children }: { children: ReactNode }) {
  const app = useApp();
  const [message, setMessage] = useState<Message | null>(null);

  useEffect(() => {
    let sent = '';
    let turn = 0;
    const plan = async (pause: Pause) => {
      const own = ++turn;
      const next = await readReminderPlan(app.store, app.now(), app.timeZone, quietUntil(), pause);
      const text = JSON.stringify(next);
      if (own !== turn || text === sent) return;
      sent = text;
      await planReminders(next);
    };
    const isInFront = () => AppState.currentState === 'active';
    // The next change or opening tries again.
    const planning = keepPlanning(app.changes, (pause) => { plan(pause).catch(() => { sent = ''; }); }, isInFront());
    const listener = AppState.addEventListener('change', () => planning.show(isInFront()));
    return () => {
      planning.stop();
      listener.remove();
    };
  }, [app]);

  const phone = useMemo((): Phone => ({
    async askOnce() {
      if (notificationsOn() || await wasTold(app.db, 'notifications')) return;
      const isAllowed = await askForNotifications();
      await setTold(app.db, 'notifications');
      if (!isAllowed) setMessage({ text: 'No countdown while locked. Turn on notifications in Settings.' });
    },
    async remindInOneHour() {
      const isAllowed = await askForNotifications();
      await setTold(app.db, 'notifications');
      if (!isAllowed || !remindersOn()) return null;
      const at = app.now() + HOUR_MS;
      await remindAt(at, await readOnce(app.store, app.now(), app.timeZone));
      return timeText(toLocal(at, app.timeZone).minute);
    },
  }), [app]);

  return (
    <PhoneContext value={phone}>
      {children}
      <Toast message={message} onDone={() => setMessage(null)} />
    </PhoneContext>
  );
}
