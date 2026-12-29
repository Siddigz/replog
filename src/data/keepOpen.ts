/** Opens each name once and gives the same result to every later call. After a failure it can be tried again. */
export function keepOpen<T>(open: (name: string) => Promise<T>): (name: string) => Promise<T> {
  const opened = new Map<string, Promise<T>>();
  return (name) => {
    const held = opened.get(name);
    if (held) return held;
    const opening = open(name);
    opened.set(name, opening);
    opening.catch(() => { opened.delete(name); });
    return opening;
  };
}
