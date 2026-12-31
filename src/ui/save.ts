import { useEffect, useRef, useState } from 'react';
import { sheets } from './Sheet';

interface Saving {
  /** Saves before the sheet closes. */
  work(): Promise<unknown>;
  onSaved?(): void;
  /** For a sheet that was closed before the saving failed. */
  onFailedLate(): void;
}

/** Saving from a sheet, which closes when it worked. `failed` is for the sheet to show, and is gone when it opens again. */
export function useSave(open: boolean, onClose: () => void): { failed: boolean; save(saving: Saving): void } {
  const [failed, setFailed] = useState(false);
  // Counts how often the sheet was closed, since it can be open again when an earlier save ends.
  const closed = useRef(0);
  useEffect(() => {
    if (!open) return;
    return () => {
      closed.current++;
      setFailed(false);
    };
  }, [open]);

  // For which opening something is being saved, so that a double tap saves once.
  const saving = useRef<number | null>(null);

  const save = ({ work, onSaved, onFailedLate }: Saving) => {
    const before = closed.current;
    if (saving.current === before) return;
    saving.current = before;
    setFailed(false);
    work().then(() => {
      if (closed.current === before) onClose();
      onSaved?.();
    }, () => {
      if (closed.current === before) {
        setFailed(true);
        sheets.failed();
      } else onFailedLate();
    }).finally(() => { if (saving.current === before) saving.current = null; });
  };
  return { failed, save };
}
