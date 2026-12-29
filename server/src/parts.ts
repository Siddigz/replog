import type { Change } from './shared';

const MAX_PARAMETER = 1_000_000;                 // characters; D1 takes at most 2 MB in one value

/** The changes as JSON lists, each short enough to be one value in a query. */
export function inParts(changes: Change[]): string[] {
  const parts: string[][] = [];
  let length = Infinity;
  for (const { table, id, updated_at, deleted, data } of changes) {
    const text = JSON.stringify([table, id, updated_at, deleted, data]);
    if (length + text.length > MAX_PARAMETER) {
      parts.push([]);
      length = 0;
    }
    parts.at(-1)!.push(text);
    length += text.length + 1;
  }
  return parts.map((part) => `[${part.join(',')}]`);
}
