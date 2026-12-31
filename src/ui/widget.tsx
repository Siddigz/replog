import { useGlobalSearchParams, usePathname, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, ToastAndroid } from 'react-native';
import { isWidgetPlaced, onWidgetPlaced, onWidgetTap, showOnWidget, takeWidgetTap } from '../device/widget';
import { startWorkout } from '../view/home';
import { currentWorkout } from '../view/openWorkout';
import { sendNewest } from '../view/planning';
import { keepSending, readWidget } from '../view/widget';
import { useApp } from './app';
import { NotificationsSheet } from './NotificationsSheet';
import { usePhone } from './phone';
import { importStep } from './review';
import { sheets } from './Sheet';
import { Toast } from './Toast';
import type { Message } from './Toast';
import { isUpdating } from './updates';

const AGAIN_MS = 50;
const GIVE_UP_MS = 2000;

/** Keeps the widget on the home screen of the phone up to date, and does what its buttons ask of the app. */
export function WidgetLink() {
  const app = useApp();
  const phone = usePhone();
  const router = useRouter();
  const path = usePathname();
  const { id, workoutId } = useGlobalSearchParams<{ id?: string; workoutId?: string }>();
  // The workout that the screen in front is about, if any.
  const about = path === '/workout' ? id : workoutId;
  const onScreen = useRef({ path, about });
  // The first screen opens this one by itself, once. It is read here before that screen takes it.
  const opening = useRef(app.forHome.workoutId);
  useEffect(() => {
    onScreen.current = { path, about };
    if (path === '/workout' && about === opening.current) opening.current = undefined;
  }, [path, about]);
  const [message, setMessage] = useState<Message | null>(null);
  const [isOff, setOff] = useState(false);

  useEffect(() => {
    const send = sendNewest({ read: () => readWidget(app.store, app.now(), app.timeZone), send: showOnWidget });
    const isInFront = () => AppState.currentState === 'active';
    const sending = keepSending(app.changes, () => send(async () => {}), isInFront(), isWidgetPlaced);
    const listener = AppState.addEventListener('change', () => sending.show(isInFront()));
    const stopListening = onWidgetPlaced(sending.again);
    return () => {
      sending.stop();
      listener.remove();
      stopListening();
    };
  }, [app]);

  useEffect(() => {
    // As the button of the first screen, from any screen.
    const start = async () => {
      // The import holds the database until it is done, so nothing may be read before this.
      const step = importStep();
      // A result that is not in front can still be seen in Settings.
      if (step === 'importing' || (step === 'done' && onScreen.current.path === '/import')) {
        setMessage({ text: `No workout started: ${step === 'done' ? 'first look at what was imported' : 'the import is still going on'}.` });
        return;
      }
      if (!await sheets.leave()) {
        // Over the sheet that stays, where our own message would not be seen.
        ToastAndroid.show(`No workout started: ${isUpdating() ? 'RepLog is updating' : 'this is not saved yet'}.`, ToastAndroid.LONG);
        return;
      }
      if (!await currentWorkout(app.store, app.now())) {
        app.locate();
        // A screen of a workout that was left open goes to the first screen now. After that, it would leave the new one.
        for (let waited = 0; onScreen.current.about && waited < GIVE_UP_MS; waited += AGAIN_MS) {
          await new Promise<void>((resolve) => { setTimeout(resolve, AGAIN_MS); });
        }
      }
      const started = await startWorkout(app.store, app.now(), app.timeZone);
      const isOpening = started === opening.current;
      opening.current = undefined;
      const front = onScreen.current;
      if (!isOpening && !(front.path === '/workout' && front.about === started)) {
        const workout = { pathname: '/workout', params: { id: started } } as const;
        // Back to it when it is under this screen, or in place of this screen.
        if (front.path === '/') router.push(workout);
        else router.dismissTo(workout);
      }
      await phone.askOnce();
    };
    const remind = async () => {
      const time = await phone.remindInOneHour();
      if (time === null) setOff(true);
      else setMessage({ text: `Reminder set for ${time}`, icon: 'bell' });
    };

    let isBusy = false;
    const take = async () => {
      if (isBusy) return;
      isBusy = true;
      try {
        for (let tap = takeWidgetTap(); tap; tap = takeWidgetTap()) await (tap === 'start' ? start() : remind());
      } catch {
        setMessage({ text: 'That did not work. Try again.' });
      }
      isBusy = false;
    };
    void take();
    return onWidgetTap(() => { void take(); });
  }, [app, phone, router]);

  return (
    <>
      <NotificationsSheet open={isOff} onClose={() => setOff(false)} />
      <Toast message={isOff ? null : message} onDone={() => setMessage(null)} />
    </>
  );
}
