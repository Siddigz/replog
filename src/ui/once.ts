import { useRef, useState } from 'react';
import { Refused } from '../view/refused';
import { sheets } from './Sheet';

/** A tap this soon after another one is the same tap. */
const SECOND_TAP_MS = 400;

/**
 * For a question on a sheet that stays open until its answer is saved. More answers do nothing meanwhile, and `isBusy` says
 * so, since a sheet that closes then would hide a failure. Nor does the second tap of a double one answer what comes next.
 */
export function useOnce(): {
  failed: boolean; refusal: string | null; isBusy(): boolean; clear(): void; once(work: () => Promise<unknown>): void;
} {
  const [failed, setFailed] = useState(false);
  // Why, when it was `Refused`.
  const [refusal, setRefusal] = useState<string | null>(null);
  const busy = useRef(false);
  const next = useRef(0);
  return {
    failed, refusal,
    isBusy: () => busy.current,
    clear: () => setFailed(false),
    once(work) {
      if (busy.current || Date.now() < next.current) return;
      busy.current = true;
      setFailed(false);
      work().then(() => { next.current = Date.now() + SECOND_TAP_MS; }).catch((error: unknown) => {
        setRefusal(error instanceof Refused ? `${error.message}.` : null);
        setFailed(true);
        sheets.failed();
      }).finally(() => { busy.current = false; });
    },
  };
}
