// The review of a file of another app, held for the whole app, so that it is still there after leaving its screen.
import { useSyncExternalStore } from 'react';
import { ChoiceError, NotFitnotesError } from '../data/fitnotes';
import type { FitnotesData, Imported } from '../data/fitnotes';
import { note } from '../device/trace';
import { Refused } from '../view/refused';
import { answerRight, importOne, importReviewed, nothingYet, readAnswers, readLibrary, saveAnswers, saveProgress, startOver, takeBack, withoutAnswer } from '../view/review';
import type { Answers, Reviewed, ReviewResult } from '../view/review';
import type { App } from './app';

export interface Review {
  data: FitnotesData;
  answers: Answers;
  /** How much of the rest is imported, or null while it is not being imported. */
  share: number | null;
  /** One is being imported or taken back, or all is started over. */
  isBusy: boolean;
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
  return review !== null && (review.isBusy || review.share !== null) ? 'importing' : null;
}

export async function openReview(app: App, data: FitnotesData): Promise<void> {
  set({ data, answers: await readAnswers(app.db, data), share: null, isBusy: false, problem: null, result: null });
}

export const closeReview = (): void => set(null);

/** Saving them can fail. Then they are only lost when the app closes. */
export function answer(app: App, change: (answers: Answers) => Answers): void {
  if (!review || review.isBusy || review.share !== null) return;
  set({ ...review, answers: change(review.answers), problem: null });
  saveAnswers(app.db, review.data, review.answers).catch(() => {});
}

/** One at a time. What it throws is told on the sheet that asked. `then` gives the answers from then on. */
async function alone<T>(app: App, work: (own: Review) => Promise<T>, then: (answers: Answers) => Answers): Promise<T> {
  if (!review || review.isBusy || review.share !== null) throw new Refused('Something else is still going on');
  const own = review;
  set({ ...own, isBusy: true, problem: null });
  note({ what: 'import', step: 'starts' });
  try {
    const result = await app.backup.alone(() => work(own));
    note({ what: 'import', step: 'done' });
    set({ ...own, problem: null, answers: then(own.answers) });
    return result;
  } catch (error) {
    note({ what: 'import', step: 'failed' });
    set({ ...own, problem: null });
    throw error instanceof ChoiceError || error instanceof NotFitnotesError ? new Refused(error.message.replace(/\.$/, '')) : error;
  }
}

export async function runOne(app: App, row: Reviewed): Promise<Imported> {
  const right = (answers: Answers): Answers => (row.becomes ? answerRight(answers, row) : answers);
  const result = await alone(app, async ({ data, answers }) => importOne(app.db, data, await readLibrary(app.store), answers, row.id, app.timeZone), right);
  answer(app, (answers) => answers);
  return result;
}

export async function runTakeBack(app: App, row: Reviewed): Promise<void> {
  await alone(app, ({ data, answers }) => takeBack(app.db, data, answers, row.id), (answers) => withoutAnswer(answers, row));
  answer(app, (answers) => answers);
}

export const runStartOver = (app: App): Promise<void> => alone(app, ({ data }) => startOver(app.db, data), () => nothingYet);

export async function runImport(app: App): Promise<void> {
  if (!review || review.isBusy || review.share !== null || review.result) return;
  const own: Review = { ...review, share: 0, problem: null };
  set(own);
  note({ what: 'import', step: 'starts' });
  const onShare = (share: number) => set({ ...own, share });
  try {
    const library = await readLibrary(app.store);
    const result = await app.backup.alone(() => importReviewed(app.db, own.data, library, own.answers, app.timeZone, onShare));
    // Its screen only saves it with an answer. What was imported stays when this fails.
    await saveProgress(app.db, own.data, library, own.answers).catch(() => {});
    note({ what: 'import', step: 'done' });
    set({ ...own, share: null, result });
  } catch (error) {
    note({ what: 'import', step: 'failed' });
    const why = error instanceof ChoiceError || error instanceof NotFitnotesError || error instanceof Refused ? error.message : 'That did not work.';
    set({ ...own, share: null, problem: `${why.replace(/\.$/, '')}. Nothing was imported.` });
  }
}
