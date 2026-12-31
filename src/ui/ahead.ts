import { useEffect, useState } from 'react';
import { notYetSaved, settings } from '../view/settings';
import type { Settings } from '../view/settings';
import { useApp } from './app';

/**
 * Settings as they show: what was changed on this screen comes before what is saved, until that is the same. When a
 * change cannot be saved, the saved one shows again.
 */
export function useAhead<Own extends keyof Settings>(saved: Pick<Settings, Own> | null, onFailed: () => void): {
  shown: Pick<Settings, Own> | null; change<K extends Own>(key: K, to: Settings[K]): void;
} {
  const app = useApp();
  const [changed, setChanged] = useState<Partial<Pick<Settings, Own>>>({});
  useEffect(() => {
    if (saved) setChanged((before) => notYetSaved(before, saved));
  }, [saved]);
  return {
    shown: saved && { ...saved, ...changed },
    change(key, to) {
      setChanged((before) => ({ ...before, [key]: to }));
      settings(app.store).set(key, to).catch(() => {
        setChanged(({ [key]: _, ...others }) => others as unknown as Partial<Pick<Settings, Own>>);
        onFailed();
      });
    },
  };
}
