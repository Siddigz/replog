import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { beep } from '../device/beep';
import { keepReading } from '../view/live';
import { isJustOver, readRest, restLeft } from '../view/rest';
import type { Rest } from '../view/rest';
import { useApp } from './app';

const TICK_MS = 250;

interface RestState {
  /** Seconds, 0 when there is no rest. */
  left: number;
  /** While a hold is timed, the rest neither shows nor buzzes. */
  setHolding(isHolding: boolean): void;
}

const RestContext = createContext<RestState>({ left: 0, setHolding: () => {} });

export const useRest = (): RestState => useContext(RestContext);

/** Counts the rest after each set, and buzzes at the end on whichever screen is in front. */
export function RestProvider({ children }: { children: ReactNode }) {
  const app = useApp();
  const [rest, setRest] = useState<Rest | null>(null);
  const [isHolding, setHolding] = useState(false);
  const [left, setLeft] = useState(0);

  useEffect(() => keepReading(app.changes, () => readRest(app.store), {
    value: setRest,
    // The next change reads again.
    error: () => {},
  }).stop, [app]);

  // Reading again gives the same rest as a new object, which must not start the count again.
  const { setId, at, seconds } = rest ?? { setId: null, at: 0, seconds: 0 };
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
      if (isJustOver({ at, seconds }, app.now())) beep();
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [app, setId, at, seconds, isHolding]);

  const state = useMemo(() => ({ left, setHolding }), [left]);
  return <RestContext value={state}>{children}</RestContext>;
}
