// The licences of what the app is made with. scripts/licences.ts writes the list.
import licences from '../library/licences.json';

export interface Library {
  name: string;
  licence: string;
  /** Its paragraphs. */
  parts: string[];
}

/** By name. The place in this list is the address of the text. */
export const libraries: { name: string; licence: string }[] = licences.libraries;

export function libraryAt(row: string): Library | null {
  const library = /^\d+$/.test(row) ? licences.libraries[Number(row)] : undefined;
  if (!library) return null;
  const { name, licence, text } = library;
  const notice = 'notice' in library ? library.notice : '';
  return { name, licence, parts: [...paragraphs(notice ?? ''), ...paragraphs(licences.texts[text] ?? '')] };
}

// A line that is short, or ends a sentence before the page was full, ends where its writer wanted.
const isShort = (line: string) => line.length < 50 || (line.length < 60 && /[.:]$/.test(line));
const STARTS = /^([*•-]\s|\d{1,2}[.)]\s|\(?[a-z]\)\s|\(\d\)\s|copyright (\(c\)|©|\d)|all rights reserved\b)/i;

/**
 * The texts are written for a page of 80 letters. On a phone each of those lines would end in the middle, so the lines of
 * a paragraph become one again. The words stay as they are.
 */
export function paragraphs(text: string): string[] {
  const lines = text.split('\n').map((line) => line.trim()).filter((line) => !/^[=\-_*#]+$/.test(line));
  return lines.join('\n').split(/\n{2,}/).filter((part) => part.trim()).map((part) => (
    part.trim().split('\n').reduce((all, line, i, own) => (
      `${all}${isShort(own[i - 1] ?? '') || STARTS.test(line) ? '\n' : ' '}${line}`))
  ));
}
