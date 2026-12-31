// The sheets that are open, so that something outside them can close them before it shows another screen.

const AGAIN_MS = 100;
const GIVE_UP_MS = 2000;

export interface Sheets {
  /** For a sheet that opens, with what its X does. Gives back what to call once it has closed. */
  add(close: () => void): () => void;
  count(): number;
  /**
   * Closes what is open. One can stay for a moment, such as while it saves, or show another in its place, so this asks
   * again. False when one still stays, such as during a download, or because what it saved failed meanwhile.
   */
  leave(): Promise<boolean>;
  /** Waits until none is open. */
  closed(): Promise<void>;
  /** For when saving failed and a sheet now says so: it is not closed by a `leave` from before. */
  failed(): void;
}

export function createSheets(): Sheets {
  const open = new Set<{ close(): void }>();
  let failures = 0;
  return {
    add(close) {
      const sheet = { close };
      open.add(sheet);
      return () => { open.delete(sheet); };
    },
    count: () => open.size,
    failed() { failures++; },
    async closed() {
      while (open.size > 0) await new Promise<void>((resolve) => { setTimeout(resolve, AGAIN_MS); });
    },
    async leave() {
      const before = failures;
      for (let waited = 0; open.size > 0; waited += AGAIN_MS) {
        if (waited >= GIVE_UP_MS || failures !== before) return false;
        [...open].forEach(({ close }) => close());
        await new Promise<void>((resolve) => { setTimeout(resolve, AGAIN_MS); });
      }
      return true;
    },
  };
}
