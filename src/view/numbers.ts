// The numbers typed and stepped on screen.

export const MAX = 9999;

/** Null for anything that is not a number from 0 to 9999. A comma counts as a decimal point. */
export function parseNumber(text: string, { min = 0 } = {}): number | null {
  const plain = text.trim().replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(plain)) return null;
  const value = Number(plain);
  return value >= min && value <= MAX ? value : null;
}

/**
 * One tap on plus, or on minus with a negative step. With a `start`, an empty number starts there, and minus stops there
 * unless a smaller one was typed.
 */
export function stepBy(value: number | null, step: number, min: number, start = 0): number {
  if (value === null && start > 0) return start;
  const from = value ?? 0;
  const next = Math.min(MAX, Math.max(from >= start ? Math.max(min, start) : min, from + step));
  return Math.round(next * 1000) / 1000;
}

export function formatNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
}

// A character of Barlow Condensed Bold is no wider than this part of its size.
const CHARACTER = 0.42;

/** The size at which a large number still fits the room it has. */
export function fitSize(text: string, size: number, room: number): number {
  return room > 0 ? Math.min(size, room / (text.length * CHARACTER)) : size;
}

/** A title gets smaller to fit on one line, and a longer one goes on two. */
export function titleSize(text: string, room: number): { size: number; lines: number } {
  const size = Math.floor(fitSize(text, 38, room));
  return size >= 28 ? { size, lines: 1 } : { size: 24, lines: 2 };
}
