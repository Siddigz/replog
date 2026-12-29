import { useEffect, useRef, useState } from 'react';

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

  const save = ({ work, onSaved, onFailedLate }: Saving) => {
    const before = closed.current;
    setFailed(false);
    work().then(() => {
      if (closed.current === before) onClose();
      onSaved?.();
    }, () => {
      if (closed.current === before) setFailed(true);
      else onFailedLate();
    });
  };
  return { failed, save };
}
