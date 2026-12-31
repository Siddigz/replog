// The review of a file of another app, held for the whole app, so that it is still there after leaving its screen.
import { useSyncExternalStore } from 'react';
import { ChoiceError, NotFitnotesError } from '../data/fitnotes';
import type { FitnotesData } from '../data/fitnotes';
import { note } from '../device/trace';
import { Refused } from '../view/refused';
import { importReviewed, readAnswers, readLibrary, saveAnswers } from '../view/review';
import type { Answers, ReviewResult } from '../view/review';
import type { App } from './app';

export interface Review {
  data: FitnotesData;
  answers: Answers;
  /** How much is imported, or null while nothing is. */
  share: number | null;
  /** Why the import did not work. */
  problem: string | null;
  result: ReviewResult | null;
}

let review: Review | null = null;
const listeners = new Set<() => void>();

function set(next: Review | null): void {
  review = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const useReview = (): Review | null => useSyncExternalStore(subscribe, () => review);

/** Its screen must not be left for these, or what came of it would not be seen. Leaving it with a result forgets that. */
export function importStep(): 'importing' | 'done' | null {
  if (review?.result) return 'done';
  return review !== null && review.share !== null ? 'importing' : null;
}

export async function openReview(app: App, data: FitnotesData): Promise<void> {
  set({ data, answers: await readAnswers(app.db, data), share: null, problem: null, result: null });
}

export const closeReview = (): void => set(null);

/** Saving them can fail. Then they are only lost when the app closes. */
export function answer(app: App, change: (answers: Answers) => Answers): void {
  if (!review || review.share !== null) return;
  set({ ...review, answers: change(review.answers), problem: null });
  saveAnswers(app.db, review.data, review.answers).catch(() => {});
}

export async function runImport(app: App): Promise<void> {
  if (!review || review.share !== null || review.result) return;
  const own: Review = { ...review, share: 0, problem: null };
  set(own);
  note({ what: 'import', step: 'starts' });
  const onShare = (share: number) => set({ ...own, share });
  try {
    const library = await readLibrary(app.store);
    const result = await app.backup.alone(() => importReviewed(app.db, own.data, library, own.answers, app.timeZone, onShare));
    note({ what: 'import', step: 'done' });
    set({ ...own, share: null, result });
  } catch (error) {
    note({ what: 'import', step: 'failed' });
    const why = error instanceof ChoiceError || error instanceof NotFitnotesError || error instanceof Refused ? error.message : 'That did not work.';
    set({ ...own, share: null, problem: `${why.replace(/\.$/, '')}. Nothing was imported.` });
  }
}
