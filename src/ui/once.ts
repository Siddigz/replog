import { useRef, useState } from 'react';

/**
 * For a question on a sheet that stays open until its answer is saved. More answers do nothing meanwhile, and `isBusy` says
 * so, since a sheet that closes then would hide a failure.
 */
export function useOnce(): { failed: boolean; isBusy(): boolean; clear(): void; once(work: () => Promise<unknown>): void } {
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  return {
    failed,
    isBusy: () => busy.current,
    clear: () => setFailed(false),
    once(work) {
      if (busy.current) return;
      busy.current = true;
      setFailed(false);
      work().catch(() => setFailed(true)).finally(() => { busy.current = false; });
    },
  };
}
