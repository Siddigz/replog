import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { keepReading } from '../view/live';
import { useApp } from './app';

export interface Live<T> { value: T | null; error: Error | null; reload(): void }

/**
 * What `read` gives, read again after any write and when the app comes back to the front. Behind another screen it waits
 * until it is in front again. While it reads again, or when that fails, `value` stays the last one: give the Screen
 * `readProblem` of the result, so that the failure shows. When `read` depends on something the owner chooses, such as a
 * search, put that in `key`: a new key reads again at once.
 */
export function useLive<T>(read: () => Promise<T>, key = ''): Live<T> {
  const { changes } = useApp();
  const [value, setValue] = useState<{ current: T } | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(read);
  useEffect(() => { latest.current = read; });

  const reading = useRef<ReturnType<typeof keepReading> | null>(null);
  const isInFront = useRef(true);

  useEffect(() => {
    const own = keepReading(changes, () => latest.current(), {
      value(current) {
        setValue({ current });
        setError(null);
      },
      error: setError,
    });
    own.show(isInFront.current);
    reading.current = own;
    return own.stop;
  }, [changes, key, attempt]);

  useFocusEffect(useCallback(() => {
    isInFront.current = true;
    reading.current?.show(true);
    return () => {
      isInFront.current = false;
      reading.current?.show(false);
    };
  }, []));

  return { value: value && value.current, error, reload: () => setAttempt((count) => count + 1) };
}
