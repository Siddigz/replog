// All that the online backup has to know about the import from another app.
import { readImported } from '../data/fitnotes';
import { readProgress } from '../data/importProgress';
import { hasAnswers } from '../view/review';
import { useApp } from './app';
import { useLive } from './live';

/** What to say before the online backup is turned on, or null: from then on an import cannot be taken back. */
export function useImportFirst(): string | null {
  const { db } = useApp();
  return useLive(async () => {
    const imported = await readImported(db);
    if (imported?.isSent) return null;
    if (imported && !(await readProgress(db))?.left) return 'Look through your import first. Once the backup is on, it can’t be taken back.';
    return imported || await hasAnswers(db) ? 'Finish your import first and look through it. Once the backup is on, it can’t be taken back.' : null;
  }).value;
}

/** What to say before an import that cannot be taken back, or null when it can be. */
export function useImportStays(): string | null {
  const { backup } = useApp();
  const { value } = useLive(backup.read);
  if (!value || !(value.isOn || value.wasOn)) return null;
  return value.isOn ? 'It also goes to your online copy, so it can’t be taken back after you tap Import.'
    : 'The online backup was on before, so it can’t be taken back after you tap Import.';
}
