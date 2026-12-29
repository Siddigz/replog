import { useEffect, useRef, useState } from 'react';
import { keepReading } from '../view/live';
import { useApp } from './app';

export interface Live<T> { value: T | null; error: Error | null; reload(): void }

/**
 * What `read` gives, read again after any write and when the app comes back to the front. While it reads again, or when
 * that fails, `value` stays the last one: give the Screen `readProblem` of the result, so that the failure shows. When `read` depends on something the owner chooses, such as a search, put
 * that in `key`: a new key reads again at once.
 */
export function useLive<T>(read: () => Promise<T>, key = ''): Live<T> {
  const { changes } = useApp();
  const [value, setValue] = useState<{ current: T } | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(read);
  useEffect(() => { latest.current = read; });

  useEffect(() => keepReading(changes, () => latest.current(), {
    value(current) {
      setValue({ current });
      setError(null);
    },
    error: setError,
  }), [changes, key, attempt]);

  return { value: value && value.current, error, reload: () => setAttempt((count) => count + 1) };
}
