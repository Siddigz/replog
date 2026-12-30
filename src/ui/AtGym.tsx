import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { openText } from '../view/home';
import { useApp } from './app';
import { Text } from './Text';

const MINUTE = 60_000;

/** The minutes of the workout in progress, for the first screen. They go on while it is in front. */
export function AtGym({ since, gymId }: { since: number; gymId: string | null }) {
  const app = useApp();
  const [now, setNow] = useState(() => app.now());

  useFocusEffect(useCallback(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      setNow(app.now());
      timer = setTimeout(tick, MINUTE - Math.max(0, app.now() - since) % MINUTE);
    };
    tick();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
      else clearTimeout(timer);
    });
    return () => {
      clearTimeout(timer);
      listener.remove();
    };
  }, [app, since]));

  return <Text kind="strong" size={18}>{openText(since, gymId, now)}</Text>;
}
