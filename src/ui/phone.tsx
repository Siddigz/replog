import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';
import { toLocal } from '../core/dates';
import { askForNotifications, notificationsOn } from '../device/notifications';
import { planReminders, quietUntil, remindAt } from '../device/reminders';
import { keepReading } from '../view/live';
import { readReminderPlan, setTold, timeText, wasTold } from '../view/reminders';
import { useApp } from './app';
import { Toast } from './Toast';
import type { Message } from './Toast';

const HOUR_MS = 3_600_000;
// Planning reads the whole history, so it stays out of the way of a set that was just logged.
const PLAN_AFTER_MS = 1500;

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

  const readPlan = useCallback(() => readReminderPlan(app.store, app.now(), app.timeZone, quietUntil()), [app]);

  useEffect(() => {
    let sent = '';
    const isInFront = () => AppState.currentState === 'active';
    const reading = keepReading(app.changes, async () => {
      await new Promise<void>((resolve) => { setTimeout(resolve, PLAN_AFTER_MS); });
      return readPlan();
    }, {
      value(plan) {
        const text = JSON.stringify(plan);
        // In the background, the daily reminders would start again without the owner having opened the app.
        if (text === sent || !isInFront()) return;
        sent = text;
        // The next change or opening tries again.
        planReminders(plan).catch(() => { sent = ''; });
      },
      error: () => {},
    });
    const listener = AppState.addEventListener('change', () => reading.show(isInFront()));
    return () => {
      reading.stop();
      listener.remove();
    };
  }, [app, readPlan]);

  const phone = useMemo((): Phone => ({
    async askOnce() {
      if (notificationsOn() || await wasTold(app.db, 'notifications')) return;
      const isAllowed = await askForNotifications();
      await setTold(app.db, 'notifications');
      if (!isAllowed) setMessage({ text: 'No beep while locked. Turn on notifications in Settings.' });
    },
    async remindInOneHour() {
      const isAllowed = await askForNotifications();
      await setTold(app.db, 'notifications');
      if (!isAllowed) return null;
      const at = app.now() + HOUR_MS;
      await remindAt(at, (await readPlan()).once);
      return timeText(toLocal(at, app.timeZone).minute);
    },
  }), [app, readPlan]);

  return (
    <PhoneContext value={phone}>
      {children}
      <Toast message={message} onDone={() => setMessage(null)} />
    </PhoneContext>
  );
}
