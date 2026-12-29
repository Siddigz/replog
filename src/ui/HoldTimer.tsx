import { useEffect, useRef } from 'react';
import { useApp } from './app';
import { Button } from './Button';

const TICK_MS = 250;

interface HoldTimerProps {
  /** When it was started, or null while it stands still. */
  startedAt: number | null;
  onStart(): void;
  onStop(): void;
  /** Gets each new number of seconds. */
  onSeconds(seconds: number): void;
}

/** Counts a hold. The seconds show in the box above it. */
export function HoldTimer({ startedAt, onStart, onStop, onSeconds }: HoldTimerProps) {
  const app = useApp();
  const tell = useRef(onSeconds);
  useEffect(() => { tell.current = onSeconds; });

  useEffect(() => {
    if (startedAt === null) return;
    let shown = -1;
    const tick = () => {
      const seconds = Math.max(0, Math.floor((app.now() - startedAt) / 1000));
      if (seconds !== shown) tell.current(seconds);
      shown = seconds;
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, [app, startedAt]);

  return startedAt === null
    ? <Button kind="tool" text="Start timer" onPress={onStart} />
    : <Button kind="tool" text="Stop" onPress={onStop} />;
}
