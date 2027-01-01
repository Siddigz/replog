// Looking through the exercises of a file of another app, and importing them one at a time or all that are left. Which of
// them are imported is read from the rows themselves, and those say then what an exercise became.
import { canHaveHelp } from '../core/help';
import { HOME, isHome } from '../core/home';
import { likeness, words } from '../core/likeness';
import { bothNames, byName } from '../core/names';
import type { Kind, LocalDate, Measure, Unit } from '../core/types';
import type { Db } from '../data/db';
import { WEIGHTS, importFitnotes, isAssisted, matchExercises, readHere, removeFitnotes } from '../data/fitnotes';
import type { FitnotesData, Found, Here, HereOf, Imported, ImportResult, NotKept, OwnExercise } from '../data/fitnotes';
import { createStore, usesMachines } from '../data/store';
import { checkClock, inUnit } from '../data/workoutCsv';
import type { Store } from '../data/store';
import { searchKey } from './find';
import { placesFor } from './gyms';
import type { Gym } from './gyms';
import { capital, dateText, kindText, listText } from './names';
import { Refused } from './refused';

/** An exercise that RepLog has, of the library or added by the owner. */
export interface LibraryExercise { id: string; name: string; kind: Kind; measure: Measure; common: number }

export type Becomes = { to: 'library'; exerciseId: string } | { to: 'own' } & OwnExercise | { to: 'skip' };

/** `true` is for only at home, and `false` for only at a gym. */
export type AtHome = boolean | 'both';

/** What the owner said. The exercises go by their id and name, so that the answers never go to those of another file. */
export interface Answers {
  becomes: Record<string, Becomes>;
  /** Whether one was done at home and not at a gym. Until version 6 it was never both. */
  home: Record<string, AtHome>;
  /** The ids of the gyms, or Home, that a machine is at. Version 4 did not ask, so its answers lack this. */
  gyms?: Record<string, string[]>;
  /** What the weights are in, for a file that does not say so. */
  unit?: Unit;
}
export const nothingYet: Answers = { becomes: {}, home: {} };

/** Said of one that becomes nothing. */
const MISSING = { new: 'Not found in RepLog', some: 'Its exercise was deleted in RepLog', imported: 'Its exercise was deleted in RepLog', nothing: 'Nothing to import' };

/** One exercise of the file, or its body weights, as it stands now. */
export interface Reviewed {
  id: number | typeof WEIGHTS;
  key: string;
  /** In the file. */
  name: string;
  /** What it is called in RepLog, such as "Leg Press", with "Maybe" for a guess. The name in the file when it is nothing there. */
  title: string;
  /** The same without "Maybe". */
  called: string;
  /** With `some`, a newer file has more than was imported. `nothing` is for one without anything that can be imported. */
  state: 'new' | 'some' | 'imported' | 'nothing';
  /** The id of the row by which to tell later whether it is imported, or null. */
  last: string | null;
  /** The name in RepLog that was guessed. The list goes by it, so that no answer moves a row. */
  sortName: string;
  measure: Measure;
  sets: number;
  /** Such as "Leg press in your file, 23 sets, last on Oct 3", without the name when it is the same in RepLog. */
  detail: string;
  /** Null when nothing like it was found. While it is open this is only a guess. */
  becomes: Becomes | null;
  /** It was done at home and nowhere else. With gyms to choose, only what was imported before they were asked. */
  home: boolean;
  /** It was done at a gym and at home. Never with gyms to choose. */
  both: boolean;
  /** Where its machine is said to be, which can be nowhere. Null when that is not asked. */
  gyms: string[] | null;
  /** Such as "Machine, gym". */
  text: string;
  /** The same without the place, such as "Machine", which can be nothing. */
  what: string;
  /** Such as "2 sets without reps are not kept", or null. */
  notKept: string | null;
  /** What becomes of the weights of one whose name says it is assisted, or null. */
  help: string | null;
  /** What to show a picture of, or null for nothing. */
  pictured: { exerciseId: string } | { kind: Kind } | null;
  /** It had to be checked, also after it was answered. Not once it is imported. */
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

const stateOf = (here: Here | undefined): Reviewed['state'] => {
  if (!here || (here.fresh > 0 && here.there === 0)) return 'new';
  if (here.fresh > 0) return 'some';
  return here.there > 0 ? 'imported' : 'nothing';
};

/**
 * Where the owner said that a machine is, without what was deleted since. Null for what is no machine, or without a gym to
 * choose. The category of the file says nothing here, so that no place is ever filled in.
 */
function placesOf(key: string, answers: Answers, onMachine: boolean, gyms: Gym[]): string[] | null {
  if (!onMachine || !gyms.some(({ id }) => !isHome(id))) return null;
  const said = answers.gyms?.[key] ?? (answers.home[key] ? [HOME.id] : []);
  return said.filter((id) => isHome(id) || gyms.some((gym) => gym.id === id));
}
/** Those that were done at home and at a gym, without what has a machine: that one is at Home itself. */
const bothOf = (rows: Reviewed[]): Set<number> => new Set(rows.flatMap(({ id, both, onMachine }) => (id !== WEIGHTS && both && !onMachine ? [id] : [])));

/** Those that were only done at home. Of the machines with gyms to choose, only what was imported as that before gyms were asked. */
async function homeOf(db: Db, rows: Reviewed[]): Promise<Set<number>> {
  const { imported } = await createStore(db, { now: () => 0, newId: () => { throw new Error('Nothing is saved here'); } }).listAt(HOME.id);
  return new Set(rows.flatMap(({ id, home, gyms, becomes }) => (
    id !== WEIGHTS && home && (gyms === null || (becomes?.to === 'library' && imported.has(becomes.exerciseId))) ? [id] : [])));
}

/** The exercises. `here` is what was imported of them, and `gyms` are those that are saved. */
export function reviewOf(
  data: FitnotesData, library: LibraryExercise[], answers: Answers, today: LocalDate, here?: HereOf, saved: Gym[] = [],
): Reviewed[] {
  const byId = new Map(library.map((exercise) => [exercise.id, exercise]));
  const matches = new Map(matchExercises(data, library).map((match) => [match.fitnotesId, match]));
  const last = new Map<number, LocalDate>();
  for (const { exerciseId, date } of data.sets) if (date > (last.get(exerciseId) ?? '')) last.set(exerciseId, date);

  const weighted = new Set(data.sets.filter(({ weightLb }) => weightLb > 0).map(({ exerciseId }) => exerciseId));
  const all = data.exercises.map((exercise) => {
    const key = keyOf(exercise);
    const match = matches.get(exercise.id)!;
    const guess: Becomes | null = match.leftOut ? { to: 'skip' } : match.exerciseId === null ? null : { to: 'library', exerciseId: match.exerciseId };
    const own = here?.exercises.get(exercise.id);
    const state = stateOf(own);
    const isOver = state === 'imported' || state === 'nothing';
    // Once some of it is here, that says what it became, unless that exercise was deleted.
    const onNow: Becomes | null = own?.exerciseId && byId.has(own.exerciseId) ? { to: 'library', exerciseId: own.exerciseId } : null;
    const said = onNow ?? (isOver ? undefined : answers.becomes[key] as Becomes | undefined);
    // One that was deleted since is no answer any more.
    const isGone = said?.to === 'library' && !byId.has(said.exerciseId);
    const becomes = said && !isGone ? said : isOver ? null : guess;
    const isUnsure = !isOver && onNow === null && (!match.sure || isGone || state === 'some');
    const kind = becomes?.to === 'library' ? byId.get(becomes.exerciseId)!.kind : becomes?.to === 'own' ? becomes.kind : null;
    const onMachine = kind !== null && usesMachines(kind);
    const gyms = placesOf(key, answers, onMachine, saved);
    const home = (!gyms || (!answers.gyms?.[key] && (own?.there ?? 0) > 0)) && (answers.home[key] ?? exercise.home ?? false) === true;
    const both = !gyms && answers.home[key] === 'both';
    const isOpen = isUnsure && (!said || isGone);
    const isAssistedOne = becomes !== null && becomes.to !== 'skip' && isAssisted(exercise.name) && weighted.has(exercise.id);
    const isHelp = becomes?.to === 'library' && canHaveHelp(becomes.exerciseId);
    return {
      id: exercise.id, key, state, last: own?.last ?? null, name: exercise.name, measure: exercise.measure, sets: exercise.sets, becomes,
      sortName: guess?.to === 'library' ? byId.get(guess.exerciseId)!.name : exercise.name, home, both, gyms, isUnsure, isOpen, onMachine, kind,
      notKept: exercise.notKept ? notKeptText(exercise.notKept, exercise.measure) : null,
      help: !isAssistedOne ? null : isHelp ? 'Its weights are imported as help, not as added weight' : 'Its weights are imported as weight, not as help',
      detail: `${setsText(exercise.sets)}${state === 'some' ? `, ${own!.fresh.toLocaleString('en-US')} of them new` : ''}, last on ${dateText(last.get(exercise.id)!, today)}`,
      pictured: becomes?.to === 'library' ? { exerciseId: becomes.exerciseId } : becomes?.to === 'own' ? { kind: becomes.kind } : null,
    };
  });

  const rows = all.map(({ kind, ...row }) => {
    const { becomes, isOpen, onMachine } = row;
    if (becomes === null || becomes.to === 'skip') return { ...row, title: row.name, called: row.name, text: becomes ? 'Left out' : MISSING[row.state], what: '' };
    const called = becomes.to === 'library' ? byId.get(becomes.exerciseId)!.name : becomes.name;
    const kindWord = onMachine ? kindText(kind!).toLowerCase() : '';
    // Once it is imported, its settings say where it is.
    const at = row.gyms === null ? [row.both ? 'gym and home' : row.home ? 'home' : 'gym'] : isLeft(row) && row.gyms.length > 0 ? [`at ${listText(placesFor(saved).filter(({ id }) => row.gyms!.includes(id)).map(({ name }) => name))}`] : [];
    const what = [...(becomes.to === 'own' ? ['your own'] : []), ...(called.toLowerCase().includes(kindWord) ? [] : [kindWord])];
    return {
      ...row, called, title: `${isOpen ? 'Maybe ' : ''}${called}`, text: capital([...what, ...at].join(', ')), what: capital(what.join(', ')),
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

const savedGyms = (db: Db): Promise<Gym[]> => db.all('SELECT id, name FROM gyms WHERE deleted = 0');

/** The body weights of the file, like an exercise, or null when it has none that can be imported. */
function weightsOf({ bodyWeights }: FitnotesData, today: LocalDate, { weights }: HereOf): Reviewed | null {
  const state = stateOf(weights);
  if (state === 'nothing') return null;
  const last = bodyWeights.reduce((latest, { date }) => (date > latest ? date : latest), '');
  const name = 'Body weights';
  return {
    id: WEIGHTS, key: WEIGHTS, state, last: weights.last, name, title: name, called: name, sortName: name, measure: 'reps', sets: 0,
    detail: `${bodyWeights.length.toLocaleString('en-US')} in your file${state === 'some' ? `, ${weights.fresh.toLocaleString('en-US')} of them new` : ''}, last on ${dateText(last, today)}`,
    becomes: null, home: false, both: false, gyms: null, text: '', what: '', notKept: null, help: null, pictured: null, isUnsure: false, isOpen: false, onMachine: false, sameAs: [],
  };
}

/** All of a file: its exercises, and its body weights. */
export function listOf(data: FitnotesData, library: LibraryExercise[], answers: Answers, today: LocalDate, here: HereOf, gyms: Gym[] = []): Reviewed[] {
  const weights = weightsOf(data, today, here);
  return [...reviewOf(data, library, answers, today, here, gyms), ...(weights ? [weights] : [])];
}

/** Whether "Import the rest" brings it, once it is answered. */
export const isLeft = ({ state, becomes }: Pick<Reviewed, 'state' | 'becomes'>): boolean => (state === 'new' || state === 'some') && becomes?.to !== 'skip';

/** Such as "3 of 40 imported". `some` are those of which a newer file has more. */
export function progressText({ imported, some = 0, total }: { imported: number; some?: number; total: number }): string {
  if (imported + some === 0) return 'Nothing imported yet';
  return `${imported} of ${total} imported${some > 0 ? `, ${some} with something new` : ''}`;
}
export const progressOf = (rows: Reviewed[]): { imported: number; some: number; total: number } => ({
  imported: rows.filter(({ state }) => state === 'imported').length, some: rows.filter(({ state }) => state === 'some').length, total: rows.length,
});

/**
 * Those with the most sets first. Those to check stay in their part when they were answered, so that no row moves under the
 * finger.
 */
export function partsOf(rows: Reviewed[]): { heading: string; rows: Reviewed[] }[] {
  rows = [...rows].sort((a, b) => b.sets - a.sets || byName(a.sortName, b.sortName));
  return [
    { heading: 'Please check', rows: rows.filter(({ isUnsure }) => isUnsure) },
    { heading: 'These look right', rows: rows.filter((row) => !row.isUnsure && isLeft(row)) },
    { heading: 'Left out', rows: rows.filter((row) => !row.isUnsure && !isLeft(row) && row.state !== 'imported') },
    { heading: 'Imported', rows: rows.filter(({ state }) => state === 'imported') },
  ].filter((part) => part.rows.length > 0);
}

export const answersFrom = (answers: Answers, { key }: Reviewed, { becomes, home, gyms }: { becomes?: Becomes | null; home?: AtHome; gyms?: string[] }): Answers => ({
  ...answers,
  ...(becomes && { becomes: { ...answers.becomes, [key]: becomes } }),
  ...(home !== undefined && { home: { ...answers.home, [key]: home } }),
  ...(gyms && { gyms: { ...answers.gyms, [key]: gyms } }),
});

/** Chooses a place where a machine is, or takes the choice back. Two quick taps both count. */
export function toggleGym(answers: Answers, row: Reviewed, gymId: string): Answers {
  const now = answers.gyms?.[row.key] ?? row.gyms ?? [];
  return answersFrom(answers, row, { gyms: now.includes(gymId) ? now.filter((id) => id !== gymId) : [...now, gymId] });
}

/** The same for Gym and Home, of which one always stays. */
export function togglePlace(answers: Answers, row: Reviewed, place: 'gym' | 'home'): Answers {
  const now = answers.home[row.key] ?? (row.both ? 'both' : row.home);
  const atGym = (now !== true) !== (place === 'gym');
  const atHome = (now !== false) !== (place === 'home');
  return atGym || atHome ? answersFrom(answers, row, { home: atGym && atHome ? 'both' : atHome }) : answers;
}

/** The guess is right. */
export const answerRight = (answers: Answers, row: Reviewed): Answers => answersFrom(answers, row, { becomes: row.becomes });

/** What a file of Strong or Hevy has that is not kept, or null. FitNotes backups have none of it. */
export const notKeptOf = ({ from, notRead = [] }: FitnotesData): string | null => (from === undefined ? null
  : `Notes, effort, supersets and times of day are not kept.${notRead.length > 0 ? ` RepLog does not know these columns and leaves them out: ${notRead.join(', ')}.` : ''}`);

/** What has to be chosen before anything is imported, or null. */
export const unitMissing = ({ unit }: Pick<Answers, 'unit'>, { asksUnit }: Pick<FitnotesData, 'asksUnit'>): string | null =>
  (asksUnit && !unit ? 'Choose lb or kg at the top' : null);

/** What has to be done before the rest is imported, or null when nothing has. */
export function blockedBy(rows: Reviewed[], answers: Pick<Answers, 'unit'>, data: Pick<FitnotesData, 'asksUnit'>): string | null {
  const open = rows.filter(({ isOpen }) => isOpen).length;
  return unitMissing(answers, data) ?? (open > 0 ? `${open} still to check` : null);
}

/** What the weights were taken for in what is imported holds for the others too. */
export const withUnit = (answers: Answers, { asksUnit }: Pick<FitnotesData, 'asksUnit'>, { unit }: Pick<HereOf, 'unit'>): Answers =>
  (asksUnit && unit ? { ...answers, unit } : answers);

export interface ReviewResult extends Omit<ImportResult, 'leftOut'> { leftOut: { name: string; sets: number }[] }

/** Imports one, or with null all that are left. */
async function bring(
  db: Db, data: FitnotesData, library: LibraryExercise[], said: Answers, timeZone: string, only: Reviewed['id'] | null, onShare?: (share: number) => void,
): Promise<ImportResult> {
  const here = await readHere(db, data);
  const answers = withUnit(said, data, here);
  const rows = reviewOf(data, library, answers, '', here, await savedGyms(db));
  const isAsked = (id: Reviewed['id']): boolean => only === null || only === id;
  const isUnanswered = only !== null && rows.some(({ id, becomes }) => id === only && (becomes === null || becomes.to === 'skip'));
  const blocked = only === null ? blockedBy(rows, answers, data) : unitMissing(answers, data) ?? (isUnanswered ? 'Choose an exercise for it first' : null);
  if (blocked !== null) throw new Refused(blocked);

  // Again, since something can have been restored after the file was opened.
  await checkClock(db, data);

  const choices = new Map<number, string>();
  const own = new Map<number, OwnExercise>();
  for (const { id, becomes } of rows) {
    if (id === WEIGHTS) continue;
    if (becomes?.to === 'own') own.set(id, becomes);
    choices.set(id, !isAsked(id) || !becomes || becomes.to === 'skip' ? 'skip' : becomes.to === 'library' ? becomes.exerciseId : 'new');
  }
  const at = new Map(rows.flatMap(({ id, gyms, both, onMachine }) => {
    const places = gyms ?? (both && onMachine ? [HOME.id] : null);
    return places && id !== WEIGHTS ? [[id, places] as const] : [];
  }));
  const file = data.asksUnit ? inUnit(data, answers.unit!) : data;
  return importFitnotes(
    db, isAsked(WEIGHTS) ? file : { ...file, bodyWeights: [] }, choices, timeZone, {
      own, home: await homeOf(db, rows), both: bothOf(rows), at, onShare,
      homeSaid: new Set(rows.flatMap(({ id, key }) => (id !== WEIGHTS && answers.home[key] !== undefined ? [id] : []))),
    });
}

/** Imports all that are left. */
export async function importReviewed(
  db: Db, data: FitnotesData, library: LibraryExercise[], answers: Answers, timeZone: string, onShare?: (share: number) => void,
): Promise<ReviewResult> {
  const { leftOut, ...result } = await bring(db, data, library, answers, timeZone, null, onShare);
  return { ...result, leftOut: data.exercises.flatMap(({ id, name }) => (leftOut.has(id) ? [{ name, sets: leftOut.get(id)! }] : [])) };
}

/** Imports one, as it is answered or guessed. */
export async function importOne(
  db: Db, data: FitnotesData, library: LibraryExercise[], answers: Answers, id: Reviewed['id'], timeZone: string,
): Promise<Imported> {
  const { workouts, sets, bodyWeights } = await bring(db, data, library, answers, timeZone, id);
  return { workouts, sets, bodyWeights };
}

/** Such as "Barbell Bench Press: 60 sets imported". */
export const importedText = ({ called, id }: Pick<Reviewed, 'called' | 'id'>, { sets, bodyWeights }: Imported): string =>
  (id === WEIGHTS ? `${count(bodyWeights, 'body weight')} imported` : `${called}: ${setsText(sets)} imported`);

export async function takeBack(db: Db, data: FitnotesData, answers: Answers, id: Reviewed['id']): Promise<void> {
  const library = await db.all<LibraryExercise>('SELECT id, name, kind, measure, common FROM exercises WHERE deleted = 0 ORDER BY rowid');
  const rows = reviewOf(data, library, answers, '', await readHere(db, data), await savedGyms(db));
  await removeFitnotes(db, { data, only: id, home: await homeOf(db, rows), both: bothOf(rows) });
}

/** For one that was taken back, so that it is answered anew. */
export function withoutAnswer(answers: Answers, { key }: Pick<Reviewed, 'key'>): Answers {
  const without = <T>(of: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(of).filter(([one]) => one !== key));
  return { ...answers, becomes: without(answers.becomes), home: without(answers.home), ...(answers.gyms && { gyms: without(answers.gyms) }) };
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

export const saveAnswers = (db: Db, data: FitnotesData, answers: Answers): Promise<void> =>
  db.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [keyFor(data), JSON.stringify(answers)]);

export const hasAnswers = async (db: Db): Promise<boolean> =>
  (await db.all('SELECT 1 FROM local WHERE key IN (?, ?, ?)', Object.values(KEYS))).length > 0;

export async function readAnswers(db: Db, data: FitnotesData): Promise<Answers> {
  const [row] = await db.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [keyFor(data)]);
  if (!row) return nothingYet;
  try {
    // Version 3 also kept whether the others were looked through, which nothing asks any more.
    const { becomes, home, gyms, unit } = JSON.parse(row.value) as Answers;
    const keys = new Set(data.exercises.map(keyOf));
    const own = <T>(of: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(of).filter(([key]) => keys.has(key)));
    return { becomes: own(becomes), home: own(home), ...(gyms && { gyms: own(gyms) }), ...(unit && { unit }) };
  } catch {
    return nothingYet;
  }
}

// For Settings, which does not have the file: the rows by which to tell what is imported. So it is right also after an import
// was removed there.
const PROGRESS = 'import_progress';
/** `rest` are those that "Import the rest" brings or brought. */
interface Progress { total: number; rest: string[] }

/** Forgets the answers, and takes back all that came from files of this app. */
export const startOver = (db: Db, data: FitnotesData): Promise<void> => db.transaction(async (tx) => {
  await removeFitnotes(tx, { data });
  await tx.run('DELETE FROM local WHERE key IN (?, ?)', [keyFor(data), PROGRESS]);
});

export const startOverText = (found: Found | null): string =>
  `This forgets your answers. ${found ? removalText(found) : 'Nothing is imported yet, so nothing else changes.'}`;

/** Whether anything was answered or imported, so that there is something to start over. */
export const hasBegun = (rows: Reviewed[], { becomes, home, gyms = {}, unit }: Answers): boolean =>
  unit !== undefined || [becomes, home, gyms].some((of) => Object.keys(of).length > 0) || rows.some(({ state }) => state === 'imported' || state === 'some');

/** Once something was begun. Writes only what is new, since every write makes the screens read again. */
export async function saveProgress(db: Db, data: FitnotesData, library: LibraryExercise[], answers: Answers): Promise<void> {
  const rows = listOf(data, library, answers, '', await readHere(db, data));
  if (!hasBegun(rows, answers)) return;
  const progress: Progress = { total: rows.length, rest: rows.flatMap((row) => (row.last !== null && (isLeft(row) || row.state === 'imported') ? [row.last] : [])) };
  const value = JSON.stringify(progress);
  const [held] = await db.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [PROGRESS]);
  if (held?.value !== value) await db.run('INSERT OR REPLACE INTO local (key, value) VALUES (?, ?)', [PROGRESS, value]);
}

/** How far the last file is, or null when none was begun with this version. */
export async function readProgress(db: Db): Promise<{ imported: number; total: number; left: number } | null> {
  const [row] = await db.all<{ value: string }>('SELECT value FROM local WHERE key = ?', [PROGRESS]);
  if (!row) return null;
  const { total, rest } = JSON.parse(row.value) as Progress;
  const ids = JSON.stringify(rest);
  const { length: imported } = await db.all(
    `SELECT id FROM sets WHERE id IN (SELECT value FROM json_each(?))
     UNION ALL SELECT id FROM body_weights WHERE id IN (SELECT value FROM json_each(?))`, [ids, ids]);
  return { imported, total, left: rest.length - imported };
}

/** What Settings says of an import that is not finished while its file is not open, or null. */
export async function goOnText(db: Db, isAnyImported: boolean): Promise<string | null> {
  const progress = await readProgress(db);
  if (!progress) return !isAnyImported && await hasAnswers(db) ? 'Choose the same file again to go on. Your answers are kept.' : null;
  if (progress.left === 0) return null;
  // A newer file can have something new of each. Then some of it is there, though nothing is whole.
  const far = progress.imported > 0 || !isAnyImported ? `${progressText(progress)}. ` : '';
  return `${far}Choose the same file again to go on.`;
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
