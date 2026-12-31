// The sheets that are open, so that something outside them can close them before it shows another screen.

const AGAIN_MS = 100;
const GIVE_UP_MS = 2000;

export interface Sheets {
  /** For a sheet that opens, with what its X does. Gives back what to call once it has closed. */
  add(close: () => void): () => void;
  /**
   * Closes what is open. One can stay for a moment, such as while it saves, or show another in its place, so this asks
   * again. False when one still stays, such as during a download.
   */
  leave(): Promise<boolean>;
}

export function createSheets(): Sheets {
  const open = new Set<{ close(): void }>();
  return {
    add(close) {
      const sheet = { close };
      open.add(sheet);
      return () => { open.delete(sheet); };
    },
    async leave() {
      for (let waited = 0; open.size > 0; waited += AGAIN_MS) {
        if (waited >= GIVE_UP_MS) return false;
        [...open].forEach(({ close }) => close());
        await new Promise<void>((resolve) => { setTimeout(resolve, AGAIN_MS); });
      }
      return true;
    },
  };
}
