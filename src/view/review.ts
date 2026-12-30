// Looking through the exercises of a FitNotes backup before it is imported. Nothing here changes a workout until
// `importReviewed`.
import { likeness, words } from '../core/likeness';
import type { Kind, LocalDate, Measure } from '../core/types';
import type { Db } from '../data/db';
import { importFitnotes, matchExercises } from '../data/fitnotes';
import type { FitnotesData, Imported, OwnExercise } from '../data/fitnotes';
import { usesMachines } from '../data/store';
import type { Store } from '../data/store';
import { searchKey } from './find';
import { dateText, kindText } from './names';
import { Refused } from './refused';

/** An exercise that RepLog has, of the library or added by the owner. */
export interface LibraryExercise { id: string; name: string; kind: Kind; measure: Measure; common: number }

export type Becomes = { to: 'library'; exerciseId: string } | { to: 'own' } & OwnExercise | { to: 'skip' };

/** What the owner said. The exercises go by their id and name, so that the answers never go to those of another file. */
export interface Answers {
  becomes: Record<string, Becomes>;
  home: Record<string, boolean>;
  /** "Looks right", for all that did not have to be checked. */
  othersRight: boolean;
}
export const nothingYet: Answers = { becomes: {}, home: {}, othersRight: false };

/** One exercise of the file, as it stands now. */
export interface Reviewed {
  id: number;
  key: string;
  name: string;
  measure: Measure;
  /** Such as "23 sets, last on Oct 3". */
  detail: string;
  /** Null when nothing like it was found. While it is open this is only a guess. */
  becomes: Becomes | null;
  home: boolean;
  /** Such as "Leg Press, machine, gym". */
  text: string;
  /** What to show a picture of, or null for nothing. */
  pictured: { exerciseId: string } | { kind: Kind } | null;
  /** It had to be checked, also after it was. */
  isUnsure: boolean;
  /** It still has to be answered. */
  isOpen: boolean;
  onMachine: boolean;
  /** Others in the file that become the same exercise, and share its history. */
  sameAs: string[];
}

type FitnotesExercise = FitnotesData['exercises'][number];
const keyOf = ({ id, name, measure }: FitnotesExercise): string => `${id}|${name}|${measure}`;

export const readLibrary = async (store: Store): Promise<LibraryExercise[]> =>
  (await store.list<LibraryExercise>('exercises')).map(({ id, name, kind, measure, common }) => ({ id, name, kind, measure, common }));

export const setsText = (sets: number): string => `${sets.toLocaleString('en-US')} ${sets === 1 ? 'set' : 'sets'}`;

export function reviewOf(data: FitnotesData, library: LibraryExercise[], answers: Answers, today: LocalDate): Reviewed[] {
  const byId = new Map(library.map((exercise) => [exercise.id, exercise]));
  const matches = new Map(matchExercises(data, library).map((match) => [match.fitnotesId, match]));
  const last = new Map<number, LocalDate>();
  for (const { exerciseId, date } of data.sets) if (date > (last.get(exerciseId) ?? '')) last.set(exerciseId, date);

  const rows = data.exercises.map((exercise) => {
    const key = keyOf(exercise);
    const match = matches.get(exercise.id)!;
    const guess: Becomes | null = match.leftOut ? { to: 'skip' } : match.exerciseId === null ? null : { to: 'library', exerciseId: match.exerciseId };
    const said = answers.becomes[key] as Becomes | undefined;
    // One that was deleted since is no answer any more.
    const isGone = said?.to === 'library' && !byId.has(said.exerciseId);
    const becomes = said && !isGone ? said : guess;
    const isUnsure = !match.sure || isGone;
    const kind = becomes?.to === 'library' ? byId.get(becomes.exerciseId)!.kind : becomes?.to === 'own' ? becomes.kind : null;
    const onMachine = kind !== null && usesMachines(kind);
    const home = answers.home[key] ?? exercise.home ?? false;
    const isOpen = isUnsure && (!said || isGone);
    const called = becomes?.to === 'library' ? byId.get(becomes.exerciseId)!.name : 'Your own';
    const kindWord = onMachine ? kindText(kind).toLowerCase() : '';
    const place = [...(called.toLowerCase().includes(kindWord) ? [] : [kindWord]), home ? 'home' : 'gym'];
    const text = becomes === null ? 'Not found in RepLog'
      : becomes.to === 'skip' ? 'Left out'
        : [`${isOpen ? 'Maybe ' : ''}${called}`, ...place].join(', ');
    return {
      id: exercise.id, key, name: exercise.name, measure: exercise.measure, becomes, home, text, isUnsure, isOpen, onMachine,
      detail: `${setsText(exercise.sets)}, last on ${dateText(last.get(exercise.id)!, today)}`,
      pictured: becomes?.to === 'library' ? { exerciseId: becomes.exerciseId } : becomes?.to === 'own' ? { kind: becomes.kind } : null,
    };
  });

  const same = new Map<string, string[]>();
  const sharedBy = ({ becomes, onMachine }: Pick<Reviewed, 'becomes' | 'onMachine'>) =>
    (becomes?.to === 'library' && !onMachine ? becomes.exerciseId : null);
  for (const row of rows) {
    const id = sharedBy(row);
    if (id !== null) same.set(id, [...same.get(id) ?? [], row.name]);
  }
  return rows.map((row) => ({ ...row, sameAs: (same.get(sharedBy(row) ?? '') ?? []).filter((name) => name !== row.name) }));
}

/** Those to check stay in their part when they were answered, so that no row moves under the finger. */
export function partsOf(rows: Reviewed[]): { heading: string; rows: Reviewed[] }[] {
  const isOut = ({ becomes }: Reviewed): boolean => becomes?.to === 'skip';
  return [
    { heading: 'Please check', rows: rows.filter(({ isUnsure }) => isUnsure) },
    { heading: 'These look right', rows: rows.filter((row) => !row.isUnsure && !isOut(row)) },
    { heading: 'Left out', rows: rows.filter((row) => !row.isUnsure && isOut(row)) },
  ].filter((part) => part.rows.length > 0);
}

export const answersFrom = (answers: Answers, { key }: Reviewed, { becomes, home }: { becomes?: Becomes | null; home?: boolean }): Answers => ({
  ...answers,
  ...(becomes && { becomes: { ...answers.becomes, [key]: becomes } }),
  ...(home !== undefined && { home: { ...answers.home, [key]: home } }),
});

/** The guess is right. */
export const answerRight = (answers: Answers, row: Reviewed): Answers => answersFrom(answers, row, { becomes: row.becomes });

/** What has to be done before the import, or null when nothing has. */
export function blockedBy(rows: Reviewed[], { othersRight }: Pick<Answers, 'othersRight'>): string | null {
  const open = rows.filter(({ isOpen }) => isOpen).length;
  if (open > 0) return `${open} still to check`;
  return othersRight || rows.every(({ isUnsure }) => isUnsure) ? null : 'Look through the others and tap “Looks right”';
}

export interface ReviewResult extends Imported { leftOut: { name: string; sets: number }[] }

/** The first and only step that saves anything. */
export async function importReviewed(
  db: Db, data: FitnotesData, library: LibraryExercise[], answers: Answers, timeZone: string, onShare?: (share: number) => void,
): Promise<ReviewResult> {
  const rows = reviewOf(data, library, answers, '');
  const blocked = blockedBy(rows, answers);
  if (blocked !== null) throw new Refused(blocked);

  const choices = new Map<number, string>();
  const own = new Map<number, OwnExercise>();
  for (const { id, becomes } of rows) {
    if (becomes?.to === 'own') own.set(id, becomes);
    choices.set(id, becomes?.to === 'library' ? becomes.exerciseId : becomes?.to === 'own' ? 'new' : 'skip');
  }
  const home = new Set(rows.filter((row) => row.home).map(({ id }) => id));
  const { workouts, sets, bodyWeights } = await importFitnotes(db, data, choices, timeZone, { own, home, onShare });
  const leftOut = data.exercises.filter(({ id }) => choices.get(id) === 'skip').map(({ name, sets: count }) => ({ name, sets: count }));
  return { workouts, sets, bodyWeights, leftOut };
}

// Kept on this phone only, so that they are there again after Android closed the app, or for another import later.
const KEY = 'fitnotes';
interface Saved extends Answers { seen: string[] }

export async function saveAnswers(db: Db, data: FitnotesData, answers: Answers): Promise<void> {
  const saved: Saved = { ...answers, seen: data.exercises.map(keyOf) };
  await db.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [KEY, JSON.stringify(saved)]);
}

export async function readAnswers(db: Db, data: FitnotesData): Promise<Answers> {
  const [row] = await db.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [KEY]);
  if (!row) return nothingYet;
  try {
    const { becomes, home, othersRight, seen } = JSON.parse(row.value) as Saved;
    const keys = data.exercises.map(keyOf);
    const own = <T>(of: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(of).filter(([key]) => keys.includes(key)));
    return { becomes: own(becomes), home: own(home), othersRight: othersRight && keys.every((key) => seen.includes(key)) };
  } catch {
    return nothingYet;
  }
}

/** What an exercise can become, those with a name most like its own first. */
export function searchLibrary(library: LibraryExercise[], { name, measure }: Pick<Reviewed, 'name' | 'measure'>, text: string): LibraryExercise[] {
  const wanted = searchKey(text);
  const own = words(name);
  return library
    .filter((one) => one.measure === measure && searchKey(one.name).includes(wanted))
    .map((one) => ({ one, like: likeness(own, words(one.name)) }))
    .sort((a, b) => b.like - a.like || a.one.common - b.one.common)
    .map(({ one }) => one);
}
