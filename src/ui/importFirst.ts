// All that the online backup has to know about the import from FitNotes. It goes when the import goes.
import { readImported } from '../data/fitnotes';
import { hasAnswers } from '../view/review';
import { useApp } from './app';
import { useLive } from './live';

/** What to say before the online backup is turned on, or null: from then on an import cannot be taken back. */
export function useImportFirst(): string | null {
  const { db } = useApp();
  return useLive(async () => {
    const imported = await readImported(db);
    if (imported) return imported.isSent ? null : 'Look through your FitNotes import first. Once the backup is on, it can’t be taken back.';
    return await hasAnswers(db) ? 'Finish your FitNotes import first and look through it. Once the backup is on, it can’t be taken back.' : null;
  }).value;
}
