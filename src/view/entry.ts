// Typing in a Stepper. What is on screen must always be what gets saved.
import { formatNumber, parseNumber } from './numbers';

export interface Entry {
  /** The text while the field is being typed in, null when it is not. */
  typed: string | null;
  /** The value the parent should have now. */
  sent: number | null;
  /** The value from before typing. An emptied field goes back to it. */
  before: number | null;
}

export interface Limits { min: 0 | 1; whole: boolean }

export const startEntry = (value: number | null): Entry => ({ typed: null, sent: value, before: value });

/** The parent's value wins over the typed text when it is not the number that was sent. */
export const followValue = (entry: Entry, value: number | null): Entry => (value === entry.sent ? entry : startEntry(value));

/** Gives back the same entry for text that is not a number within the limits, so the key does nothing. */
export function typeText(entry: Entry, text: string, { min, whole }: Limits): Entry {
  if (text === '') return { ...entry, typed: '', sent: entry.before };
  if (whole ? /\D/.test(text) : /[.,]\d{3}/.test(text)) return entry;
  const value = parseNumber(text, { min });
  return value === null ? entry : { ...entry, typed: text, sent: value };
}

export const leave = (entry: Entry): Entry => startEntry(entry.sent);

export const show = ({ typed }: Entry, value: number | null): string => typed ?? (value === null ? '' : formatNumber(value));
