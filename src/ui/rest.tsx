import { usePathname, useRouter } from 'expo-router';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { beep } from '../device/beep';
import { onOpenRest, takeOpenRest, tellPhone } from '../device/rest';
import { keepReading } from '../view/live';
import { isJustOver, readRest, restLeft } from '../view/rest';
import type { Rest } from '../view/rest';
import { nextText, restOrder } from '../view/restNotice';
import { useApp } from './app';
import { sheets } from './Sheet';

const TICK_MS = 250;
// What to do next is only for the lock screen, so it is read after the screen has shown the set that was logged.
const NEXT_AFTER_MS = 300;

interface RestState {
  /** Seconds, 0 when there is no rest. */
  left: number;
  /** While a hold is timed, the rest neither shows nor buzzes. */
  setHolding(isHolding: boolean): void;
}

const RestContext = createContext<RestState>({ left: 0, setHolding: () => {} });

export const useRest = (): RestState => useContext(RestContext);

/**
 * Counts the rest after each set, and has the phone count it too, which beeps at the end. When the phone cannot, this
 * buzzes on whichever screen is in front.
 */
export function RestProvider({ children }: { children: ReactNode }) {
  const app = useApp();
  // Undefined until it is read. A rest from before the app was ended may still be counted.
  const [rest, setRest] = useState<Rest | null>();
  const [coming, setComing] = useState({ setId: '', text: '' });
  const [isHolding, setHolding] = useState(false);
  const [left, setLeft] = useState(0);

  useEffect(() => keepReading(app.changes, () => readRest(app.store), {
    value: setRest,
    // The next change reads again.
    error: () => {},
  }).stop, [app]);

  useEffect(() => keepReading(app.changes, async () => {
    await new Promise<void>((resolve) => { setTimeout(resolve, NEXT_AFTER_MS); });
    const last = await readRest(app.store);
    // Once it is over, there is nothing left to say on the lock screen.
    return { setId: last?.setId ?? '', text: last && restLeft(last, app.now()) > 0 ? await nextText(app.store, last, app.now(), app.timeZone) : '' };
  }, { value: setComing, error: () => {} }).stop, [app]);

  // Reading again gives the same rest as a new object, which must not start the count again.
  const { setId, at, seconds } = rest ?? { setId: null, at: 0, seconds: 0 };
  const text = coming.setId === setId ? coming.text : '';
  const isWithPhone = useRef(false);
  const latest = useRef(rest);
  useEffect(() => { latest.current = rest; });
  const isRead = rest !== undefined;
  useEffect(() => {
    if (!isRead) return;
    const order = restOrder({ rest: latest.current ?? null, next: text, isHolding, now: app.now() });
    const isCounted = tellPhone(order);
    if ('start' in order) isWithPhone.current = isCounted;
  }, [app, isRead, setId, at, seconds, isHolding, text]);

  const router = useRouter();
  const path = usePathname();
  const onScreen = useRef(path);
  useEffect(() => { onScreen.current = path; }, [path]);
  useEffect(() => {
    // A tap that opened the app waits until the rest is read.
    if (!isRead) return;
    const open = async () => {
      if (!takeOpenRest() || !latest.current) return;
      const isThere = () => decodeURIComponent(onScreen.current) === `/exercise/${latest.current?.exerciseId}`;
      // First, since closing a question about its machine would leave the exercise.
      if (isThere()) return;
      if (!await sheets.leave() || !latest.current || isThere()) return;
      const { exerciseId, machineId, workoutId } = latest.current;
      router.navigate({ pathname: '/exercise/[id]', params: { id: exerciseId, workoutId, ...(machineId !== null && { machineId }) } });
    };
    void open();
    return onOpenRest(() => { void open(); });
  }, [router, isRead]);

  useEffect(() => {
    const isOver = () => {
      const next = setId === null || isHolding ? 0 : restLeft({ at, seconds }, app.now());
      setLeft(next);
      return next === 0;
    };
    if (isOver()) return;
    const timer = setInterval(() => {
      if (!isOver()) return;
      clearInterval(timer);
      if (!isWithPhone.current && isJustOver({ at, seconds }, app.now())) beep();
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [app, setId, at, seconds, isHolding]);

  const state = useMemo(() => ({ left, setHolding }), [left]);
  return <RestContext value={state}>{children}</RestContext>;
}
