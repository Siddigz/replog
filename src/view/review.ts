// Looking through the exercises of a file of another app before it is imported. Nothing here changes a workout until
// `importReviewed`.
import { canHaveHelp } from '../core/help';
import { likeness, words } from '../core/likeness';
import { bothNames, byName } from '../core/names';
import type { Kind, LocalDate, Measure, Unit } from '../core/types';
import type { Db } from '../data/db';
import { importFitnotes, isAssisted, matchExercises } from '../data/fitnotes';
import type { FitnotesData, Found, Imported, ImportResult, NotKept, OwnExercise } from '../data/fitnotes';
import { usesMachines } from '../data/store';
import { checkClock, inUnit } from '../data/workoutCsv';
import type { Store } from '../data/store';
import { searchKey } from './find';
import { capital, dateText, kindText } from './names';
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
  /** What the weights are in, for a file that does not say so. */
  unit?: Unit;
}
export const nothingYet: Answers = { becomes: {}, home: {}, othersRight: false };

/** One exercise of the file, as it stands now. */
export interface Reviewed {
  id: number;
  key: string;
  /** In the file. */
  name: string;
  /** What it is called in RepLog, such as "Leg Press", with "Maybe" for a guess. The name in the file when it is nothing there. */
  title: string;
  /** The name in RepLog that was guessed. The list goes by it, so that no answer moves a row. */
  sortName: string;
  measure: Measure;
  sets: number;
  /** Such as "Leg press in your file, 23 sets, last on Oct 3", without the name when it is the same in RepLog. */
  detail: string;
  /** Null when nothing like it was found. While it is open this is only a guess. */
  becomes: Becomes | null;
  home: boolean;
  /** Such as "Machine, gym". */
  text: string;
  /** Such as "2 sets without reps are not kept", or null. */
  notKept: string | null;
  /** Said of one whose name says it is assisted, or null. */
  help: string | null;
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

const count = (number: number, one: string): string => `${number.toLocaleString('en-US')} ${one}${number === 1 ? '' : 's'}`;
export const setsText = (sets: number): string => count(sets, 'set');

function notKeptText({ sets, distances }: NotKept, measure: Measure): string {
  const lost = sets > 0 && `${setsText(sets)} without ${measure === 'time' ? 'a time' : 'reps'} ${sets === 1 ? 'is' : 'are'} not kept`;
  if (!lost) return `The distance of ${setsText(distances)} is not kept`;
  return distances > 0 ? `${lost}, nor the distance of ${setsText(distances)}` : lost;
}

export function reviewOf(data: FitnotesData, library: LibraryExercise[], answers: Answers, today: LocalDate): Reviewed[] {
  const byId = new Map(library.map((exercise) => [exercise.id, exercise]));
  const matches = new Map(matchExercises(data, library).map((match) => [match.fitnotesId, match]));
  const last = new Map<number, LocalDate>();
  for (const { exerciseId, date } of data.sets) if (date > (last.get(exerciseId) ?? '')) last.set(exerciseId, date);

  const weighted = new Set(data.sets.filter(({ weightLb }) => weightLb > 0).map(({ exerciseId }) => exerciseId));
  const all = data.exercises.map((exercise) => {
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
    const isHelp = becomes?.to === 'library' && canHaveHelp(becomes.exerciseId) && isAssisted(exercise.name) && weighted.has(exercise.id);
    return {
      id: exercise.id, key, name: exercise.name, measure: exercise.measure, sets: exercise.sets, becomes,
      sortName: guess?.to === 'library' ? byId.get(guess.exerciseId)!.name : exercise.name, home, isUnsure, isOpen, onMachine, kind,
      hasSets: exercise.sets > (exercise.notKept?.sets ?? 0), notKept: exercise.notKept ? notKeptText(exercise.notKept, exercise.measure) : null,
      help: isHelp ? 'Its weights are imported as help, not as added weight' : null,
      detail: `${setsText(exercise.sets)}, last on ${dateText(last.get(exercise.id)!, today)}`,
      pictured: becomes?.to === 'library' ? { exerciseId: becomes.exerciseId } : becomes?.to === 'own' ? { kind: becomes.kind } : null,
    };
  });

  // One done at a gym too does not go on the list of Home.
  const atGym = new Set(all.flatMap(({ becomes, home, hasSets }) => (becomes?.to === 'library' && !home && hasSets ? [becomes.exerciseId] : [])));
  const rows = all.map(({ kind, hasSets, ...row }) => {
    const { becomes, isOpen, onMachine } = row;
    if (becomes === null || becomes.to === 'skip') return { ...row, title: row.name, text: becomes ? 'Left out' : 'Not found in RepLog' };
    const called = becomes.to === 'library' ? byId.get(becomes.exerciseId)!.name : becomes.name;
    const kindWord = onMachine ? kindText(kind!).toLowerCase() : '';
    const isAtHome = row.home && !(becomes.to === 'library' && atGym.has(becomes.exerciseId));
    const place = [...(called.toLowerCase().includes(kindWord) ? [] : [kindWord]), isAtHome ? 'home' : 'gym'];
    return {
      ...row, title: `${isOpen ? 'Maybe ' : ''}${called}`, text: capital([...(becomes.to === 'own' ? ['your own'] : []), ...place].join(', ')),
      detail: called === row.name ? row.detail : `${row.name} in your file, ${row.detail}`,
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

/**
 * Those with the most sets first. Those to check stay in their part when they were answered, so that no row moves under the
 * finger.
 */
export function partsOf(rows: Reviewed[]): { heading: string; rows: Reviewed[] }[] {
  rows = [...rows].sort((a, b) => b.sets - a.sets || byName(a.sortName, b.sortName));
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

/** What a file of Strong or Hevy has that is not kept, or null. FitNotes backups have none of it. */
export const notKeptOf = ({ from, notRead = [] }: FitnotesData): string | null => (from === undefined ? null
  : `Notes, effort, supersets and times of day are not kept.${notRead.length > 0 ? ` RepLog does not know these columns and leaves them out: ${notRead.join(', ')}.` : ''}`);

/** What has to be done before the import, or null when nothing has. */
export function blockedBy(rows: Reviewed[], { othersRight, unit }: Pick<Answers, 'othersRight' | 'unit'>, { asksUnit }: Pick<FitnotesData, 'asksUnit'>): string | null {
  if (asksUnit && !unit) return 'Choose lb or kg at the top';
  const open = rows.filter(({ isOpen }) => isOpen).length;
  if (open > 0) return `${open} still to check`;
  return othersRight || rows.every(({ isUnsure }) => isUnsure) ? null : 'Look through the others and tap “Looks right”';
}

export interface ReviewResult extends Omit<ImportResult, 'leftOut'> { leftOut: { name: string; sets: number }[] }

/** The first and only step that saves anything. */
export async function importReviewed(
  db: Db, data: FitnotesData, library: LibraryExercise[], answers: Answers, timeZone: string, onShare?: (share: number) => void,
): Promise<ReviewResult> {
  const rows = reviewOf(data, library, answers, '');
  const blocked = blockedBy(rows, answers, data);
  if (blocked !== null) throw new Refused(blocked);

  // Again, since something can have been restored after the file was opened.
  await checkClock(db, data);

  const choices = new Map<number, string>();
  const own = new Map<number, OwnExercise>();
  for (const { id, becomes } of rows) {
    if (becomes?.to === 'own') own.set(id, becomes);
    choices.set(id, becomes?.to === 'library' ? becomes.exerciseId : becomes?.to === 'own' ? 'new' : 'skip');
  }
  const home = new Set(rows.filter((row) => row.home).map(({ id }) => id));
  const { leftOut, ...result } = await importFitnotes(db, data.asksUnit ? inUnit(data, answers.unit!) : data, choices, timeZone, { own, home, onShare });
  return { ...result, leftOut: data.exercises.flatMap(({ id, name }) => (leftOut.has(id) ? [{ name, sets: leftOut.get(id)! }] : [])) };
}

/** Every set of the file is in one of the numbers. */
export function resultText({ sets, bodyWeights, leftOut, there, onDeletedDay, differing }: ReviewResult): string {
  const out = leftOut.reduce((sum, one) => sum + one.sets, 0);
  const parts = [
    [sets, 'added'], [out, 'left out'], [there, 'already here'], [onDeletedDay, 'on a day you deleted'],
    [differing, differing === 1 ? 'differs from the file, kept as it is here' : 'differ from the file, kept as they are here'],
  ] as const;
  const total = parts.reduce((sum, [number]) => sum + number, 0);
  const named = parts.filter(([number]) => number > 0).map(([number, text]) => `${number.toLocaleString('en-US')} ${text}`);
  const lines = [
    ...(total > 0 ? [`${setsText(total)} in the file: ${named.join(', ')}.`] : []),
    ...(bodyWeights > 0 ? [`${count(bodyWeights, 'body weight')} added.`] : []),
  ];
  return lines.join(' ') || 'There is nothing new in this file.';
}

export function resultTitle({ sets, bodyWeights, leftOut, there, onDeletedDay, differing }: ReviewResult): string {
  if (sets + bodyWeights > 0) return 'Imported';
  return leftOut.length > 0 && there + onDeletedDay + differing === 0 ? 'Nothing imported' : 'Nothing new';
}

/** Such as "50 workouts, 400 sets, 30 body weights". */
export const foundText = ({ workouts, sets, bodyWeights }: Imported): string =>
  ([[workouts, 'workout'], [sets, 'set'], [bodyWeights, 'body weight']] as const)
    .filter(([number]) => number > 0).map(([number, one]) => count(number, one)).join(', ');

export function removalText({ sets, bodyWeights, changed, losesChanges }: Found): string {
  const what = [...(sets > 0 ? [`${sets > 1 ? 'all ' : ''}${setsText(sets)}`] : []), ...(bodyWeights > 0 ? [count(bodyWeights, 'body weight')] : [])];
  // Without a number: an added empty weight changes sets too, and they look the same.
  const also = changed > 0 ? ', including sets you changed since' : '';
  const lost = losesChanges ? ' Names, notes and gyms you gave its exercises and machines go too, unless you logged sets on them.' : '';
  return `This removes ${what.join(' and ')} that ${sets + bodyWeights === 1 ? 'was' : 'were'} imported${also}.${lost} What you logged in RepLog stays.`;
}

// Kept on this phone only, so that they are there again after Android closed the app, or for another import later.
const KEYS = { fitnotes: 'fitnotes', strong: 'import_strong', hevy: 'import_hevy' };
const keyFor = ({ from }: Pick<FitnotesData, 'from'>): string => KEYS[from ?? 'fitnotes'];
interface Saved extends Answers { seen: string[] }

export async function saveAnswers(db: Db, data: FitnotesData, answers: Answers): Promise<void> {
  const saved: Saved = { ...answers, seen: data.exercises.map(keyOf) };
  await db.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [keyFor(data), JSON.stringify(saved)]);
}

export const hasAnswers = async (db: Db): Promise<boolean> =>
  (await db.all('SELECT 1 FROM local WHERE key IN (?, ?, ?)', Object.values(KEYS))).length > 0;

export async function readAnswers(db: Db, data: FitnotesData): Promise<Answers> {
  const [row] = await db.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [keyFor(data)]);
  if (!row) return nothingYet;
  try {
    const { becomes, home, othersRight, seen, unit } = JSON.parse(row.value) as Saved;
    const keys = data.exercises.map(keyOf);
    const own = <T>(of: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(of).filter(([key]) => keys.includes(key)));
    return { becomes: own(becomes), home: own(home), othersRight: othersRight && keys.every((key) => seen.includes(key)), ...(unit && { unit }) };
  } catch {
    return nothingYet;
  }
}

/** What an exercise can become, those with a name most like its own first. */
export function searchLibrary(library: LibraryExercise[], { name, measure }: Pick<Reviewed, 'name' | 'measure'>, text: string): LibraryExercise[] {
  const wanted = searchKey(text);
  const own = words(name);
  return library
    .filter((one) => one.measure === measure && bothNames(one).some((called) => searchKey(called).includes(wanted)))
    .map((one) => ({ one, like: Math.max(...bothNames(one).map((called) => likeness(own, words(called)))) }))
    .sort((a, b) => b.like - a.like || a.one.common - b.one.common)
    .map(({ one }) => one);
}
