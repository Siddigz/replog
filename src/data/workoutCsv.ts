// Reads the CSV files of Strong and Hevy into what the import from FitNotes takes. What a file says in a way that is not known
// is refused or named, and never guessed.
import { addDays, isLocalDate } from '../core/dates';
import type { LocalDate } from '../core/types';
import { convert } from '../core/units';
import type { Db } from './db';
import { BadRow, NotFitnotesError, check, reader, readImported } from './fitnotes';
import type { FitnotesData, OtherApp } from './fitnotes';

/** A row and its number, from 1, as a spreadsheet counts them. */
interface CsvRow { row: number; cells: string[] }

/** The rows of a CSV file, without the empty ones. Quotes can hold the delimiter, line ends and doubled quotes. `open` is the row of one that never ends. */
export function csvRows(text: string): { rows: CsvRow[]; open: number | null } {
  const plain = text.replace(/^\uFEFF/, '');
  // No name of a column has either.
  const delimiter = /^[^\r\n]*;/.test(plain) ? ';' : ',';
  const rows: CsvRow[] = [];
  let number = 1;
  let row: string[] = [];
  let field = '';
  let isQuoted = false;
  const endField = (): void => {
    row.push(field);
    field = '';
  };
  const endRow = (): void => {
    endField();
    if (row.length > 1 || row[0].trim() !== '') rows.push({ row: number, cells: row });
    row = [];
    number++;
  };
  for (let i = 0; i < plain.length; i++) {
    const letter = plain[i];
    if (isQuoted) {
      if (letter !== '"') field += letter;
      else if (plain[i + 1] === '"') field += plain[++i];
      else isQuoted = false;
    } else if (letter === '"' && field === '') isQuoted = true;
    else if (letter === delimiter) endField();
    else if (letter === '\n') endRow();
    else if (letter !== '\r') field += letter;
  }
  const open = isQuoted ? number : null;
  if (field !== '' || row.length > 0) endRow();
  return { rows, open };
}

type Cell = (column: string) => string;
interface Format {
  app: OtherApp;
  title: string;
  /** Columns by which the file is known to be of this app. */
  has: string[];
  /** Columns that must be there too. */
  needs: string[];
  /** Columns with a weight, with the unit where the name says it. One of them must be there. */
  weights: Record<string, 'kg' | 'lb' | null>;
  distances: string[];
  seconds: string;
  name: string;
  /** The day, and the minute at which the workout began, to tell workouts apart. */
  start(cell: Cell): { date: LocalDate; time: string };
  /** Whether a row is a set, and not a rest or a note. */
  isSet(cell: Cell): boolean;
  /** Columns that are known and not kept. */
  others: string[];
}

// Moments are counted from the start of 1970, which comes at different times around the world.
const isDay = (date: string): boolean => isLocalDate(date) && date > '1970-01-01';

const pad = (number: number | string): string => String(number).padStart(2, '0');

// The months in English, Italian, Spanish, French, German and Portuguese, whole and as phones shorten them. No name stands for two.
const MONTHS = [
  'january jan gennaio gen enero ene janvier janv januar jänner jän janeiro',
  'february feb febbraio febrero février févr fév februar febr fevereiro fev',
  'march mar marzo mars märz mär março',
  'april apr aprile abril abr avril avr',
  'may maggio mag mayo mai maio',
  'june jun giugno giu junio juin juni junho',
  'july jul luglio lug julio juillet juil juli julho',
  'august aug agosto ago août',
  'september sep sept settembre set sett septiembre septembre setembro',
  'october oct ottobre ott octubre octobre oktober okt outubro out',
  'november nov novembre noviembre novembro',
  'december dec dicembre dic diciembre décembre déc dezember dez dezembro',
].map((names) => names.split(' '));

/** Such as "30 Jun 2025, 19:56" or "Oct 1, 2026, 8:28 PM", by the language of the phone it came from. */
function hevyMoment(text: string): { date: LocalDate; time: string } {
  const found = /^(?:(?<day>\d{1,2})\s+(?<month>\p{L}+)\.?|(?<month2>\p{L}+)\.?\s+(?<day2>\d{1,2}),)\s+(?<year>\d{4}),?\s+(?<hour>\d{1,2}):(?<minute>[0-5]\d)(?:\s*(?<half>[AP])M)?$/iu
    .exec(text.trim().normalize('NFC'))?.groups;
  if (!found) throw new BadRow('date');
  const word = (found.month ?? found.month2).toLowerCase();
  const month = MONTHS.findIndex((names) => names.includes(word)) + 1;
  const date = `${found.year}-${pad(month)}-${pad(found.day ?? found.day2)}`;
  const hour = Number(found.hour);
  check(isDay(date) && (found.half ? hour >= 1 && hour <= 12 : hour <= 23), 'date');
  const isAfternoon = found.half?.toLowerCase() === 'p';
  return { date, time: `${pad(found.half ? hour % 12 + (isAfternoon ? 12 : 0) : hour)}:${found.minute}` };
}

const FORMATS: Format[] = [
  {
    app: 'strong', title: 'Strong',
    has: ['Exercise Name', 'Set Order'], needs: ['Date', 'Reps', 'Seconds'],
    weights: { Weight: null, 'Weight (kg)': 'kg', 'Weight (lbs)': 'lb', kg: 'kg', lbs: 'lb' },
    distances: ['Distance', 'Distance (meters)', 'km', 'mi.'], seconds: 'Seconds', name: 'Exercise Name',
    start(cell) {
      const [, date, time] = /^(\d{4}-\d\d-\d\d) ((?:[01]\d|2[0-3]):[0-5]\d):[0-5]\d$/.exec(cell('Date')) ?? [];
      check(isDay(date), 'date');
      return { date, time };
    },
    isSet(cell) {
      const order = cell('Set Order');
      if (order === 'Rest Timer' || order === 'Note') return false;
      // Warm-ups, drop sets and those to failure have a letter in place of the number.
      check(/^(\d+|[WDF])$/.test(order), 'set order');
      return true;
    },
    others: ['Workout #', 'Workout Name', 'Duration', 'Duration (sec)', 'Workout Duration', 'Weight Unit', 'Distance Unit', 'Notes', 'Workout Notes', 'RPE'],
  },
  {
    app: 'hevy', title: 'Hevy',
    has: ['exercise_title', 'set_index'], needs: ['start_time', 'reps', 'duration_seconds'],
    weights: { weight_kg: 'kg', weight_lbs: 'lb' },
    distances: ['distance_km', 'distance_miles'], seconds: 'duration_seconds', name: 'exercise_title',
    start: (cell) => hevyMoment(cell('start_time')),
    // Whatever its type is, it is one.
    isSet: () => true,
    others: ['title', 'end_time', 'description', 'superset_id', 'exercise_notes', 'set_type', 'rpe'],
  },
];

/** A number that is always the same for a text, up to 2^53. By it a set is found again in a later file, which has no ids. */
function idOf(...parts: (string | number)[]): number {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const letter of JSON.stringify(parts)) {
    const code = letter.codePointAt(0)!;
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

/** Null when the cell is empty. In some countries Strong writes 72,5. With three digits after it, the comma could be for thousands. */
function numberIn(text: string, what: string): number | null {
  if (text === '') return null;
  check(/^\d+(\.\d+|,\d{1,2})?$/.test(text), what);
  return Number(text.replace(',', '.'));
}

/** Null when the text is not a file of Strong or Hevy. */
export function readWorkoutCsv(text: string): FitnotesData | null {
  // An export of RepLog is long, and starts with a bracket.
  if (/^\uFEFF?\s*[{[]/.test(text)) return null;
  const { rows: [heading, ...lines], open } = csvRows(text);
  const columns = (heading?.cells ?? []).map((name) => name.trim());
  const format = FORMATS.find(({ has }) => has.every((name) => columns.includes(name)));
  if (!format) return null;

  const { app, title } = format;
  const bad = `RepLog cannot read this file of ${title}`;
  if (open !== null) throw new NotFitnotesError(`${bad}: row ${open} has a quote that never ends.`);
  const [weightColumn, ...moreWeights] = Object.keys(format.weights).filter((name) => columns.includes(name));
  const missing = [...format.needs.filter((name) => !columns.includes(name)), ...(weightColumn ? [] : ['weight'])];
  if (missing.length > 0) throw new NotFitnotesError(`This file of ${title} lacks a column that RepLog needs: ${missing.join(', ')}.`);
  if (moreWeights.length > 0 || new Set(columns).size < columns.length) {
    throw new NotFitnotesError(`This file of ${title} has two columns for the same thing, so RepLog cannot tell which is right.`);
  }
  const hasUnits = weightColumn === 'Weight' && columns.includes('Weight Unit');
  const known = [...format.has, ...format.needs, weightColumn, ...format.distances, ...format.others];

  const { read, refuse } = reader();
  const rows = read(lines.map((line) => ({ ...line })), ({ cells }) => {
    check((cells as string[]).length === columns.length, 'number of columns');
    const cell: Cell = (name) => ((cells as string[])[columns.indexOf(name)] ?? '').trim();
    const { date, time } = format.start(cell);
    if (!format.isSet(cell)) return null;
    const name = cell(format.name);
    check(name !== '', 'exercise name');
    const weight = numberIn(cell(weightColumn), 'weight') ?? 0;
    const unit = hasUnits ? { kg: 'kg' as const, lbs: 'lb' as const, lb: 'lb' as const }[cell('Weight Unit')] ?? null : format.weights[weightColumn];
    check(!hasUnits || unit !== null || (weight === 0 && cell('Weight Unit') === ''), 'weight unit');
    const reps = numberIn(cell('Reps') || cell('reps'), 'rep count');
    check(reps === null || Number.isSafeInteger(reps), 'rep count');
    return {
      date, time, name, weight, unit, reps,
      seconds: Math.round(numberIn(cell(format.seconds), 'duration') ?? 0),
      hasDistance: format.distances.some((column) => (numberIn(cell(column), 'distance') ?? 0) > 0),
    };
  }).filter((row) => row !== null);
  refuse(bad);
  if (rows.length === 0) throw new NotFitnotesError(`This file of ${title} has no workouts in it.`);

  const byName = new Map<string, typeof rows>();
  for (const row of rows) {
    const own = byName.get(row.name);
    if (own) own.push(row);
    else byName.set(row.name, [row]);
  }
  // Neither says how an exercise is measured. One is held when no set of it has reps or a distance.
  const isHeld = (name: string): boolean => {
    const own = byName.get(name)!;
    return own.every(({ reps, hasDistance }) => !reps && !hasDistance) && own.some(({ seconds }) => seconds > 0);
  };

  const exercises = new Map<string, FitnotesData['exercises'][number]>();
  const counted = new Map<string, number>();
  // Hevy has the newest workout first.
  const sets = [...rows].sort((a, b) => Number(a.date + a.time > b.date + b.time) - Number(a.date + a.time < b.date + b.time)).map((row) => {
    const { date, time, name, weight, unit, reps, seconds, hasDistance } = row;
    let exercise = exercises.get(name);
    if (!exercise) {
      exercise = { id: idOf(name), name, measure: isHeld(name) ? 'time' : 'reps', sets: 0 };
      exercises.set(name, exercise);
    }
    const isTimed = exercise.measure === 'time';
    const isWithoutReps = !isTimed && (reps === null || (reps === 0 && (hasDistance || seconds > 0)));
    const isWithoutTime = isTimed && seconds === 0;
    exercise.sets++;
    if (isWithoutReps || isWithoutTime || hasDistance) {
      const { sets: lost, distances } = exercise.notKept ?? { sets: 0, distances: 0 };
      exercise.notKept = isWithoutReps || isWithoutTime ? { sets: lost + 1, distances } : { sets: lost, distances: distances + 1 };
    }
    const place = JSON.stringify([date, time, name]);
    const number = (counted.get(place) ?? 0) + 1;
    counted.set(place, number);
    return {
      id: idOf(date, time, name, number), exerciseId: exercise.id, date,
      ...(unit === 'kg' ? { weightLb: convert(weight, 'kg', 'lb'), weightKg: weight } : { weightLb: weight }),
      reps: isTimed || isWithoutReps ? null : reps, seconds: isTimed && !isWithoutTime ? seconds : null, start: { time, number },
    };
  });

  const notRead = columns.filter((name) => !known.includes(name));
  const asksUnit = !hasUnits && format.weights[weightColumn] === null && rows.some(({ weight }) => weight > 0);
  return {
    from: app, exercises: [...exercises.values()], sets, bodyWeights: [],
    ...(asksUnit && { asksUnit: true as const }), ...(notRead.length > 0 && { notRead }),
  };
}

/** A file that does not say the unit of its weights, once the owner did. */
export const inUnit = (data: FitnotesData, unit: 'lb' | 'kg'): FitnotesData => (unit === 'lb' ? data : {
  ...data, sets: data.sets.map((set) => ({ ...set, weightLb: convert(set.weightLb, 'kg', 'lb'), weightKg: set.weightLb })),
});

const MOST_MINUTES = 26 * 60; // between the clocks of two places
const STEP_MINUTES = 15; // no two clocks differ by less
const SUMMER_MINUTES = 60; // by which that difference changes over the year, to both sides
const DAYS = 10; // are enough to tell

/**
 * Neither app says in which time zone it writes when a workout began. If it is that of the phone at the export, a file made
 * after a trip has every start moved, and so other ids, and each set would come in again. Refuses such a file: most of the
 * days imported here that it spans are not in it, and most of those are when the clock is moved. `makeId` is there to count.
 */
export async function checkClock(db: Db, data: FitnotesData, makeId = idOf): Promise<void> {
  if (data.from === undefined || data.sets.length === 0) return;
  const idStart = `fn-set-${data.from}-`;
  const inFile = new Set<string>();
  const names = new Map(data.exercises.map(({ id, name }) => [id, name]));
  // The first set of each exercise in each workout is enough. One that cannot be kept never came here.
  const starts = new Map<LocalDate, Map<string, { at: number; name: string; number: number }>>();
  for (const { id, exerciseId, date, reps, seconds, start } of data.sets) {
    inFile.add(`${idStart}${id}`);
    if (!start || (reps === null && seconds === null)) continue;
    if (!starts.has(date)) starts.set(date, new Map());
    const key = `${start.time} ${exerciseId}`;
    if (!starts.get(date)!.has(key)) starts.get(date)!.set(key, { at: Date.parse(`${date}T${start.time}:00Z`), name: names.get(exerciseId)!, number: start.number });
  }

  const dates = [...new Set(data.sets.map(({ date }) => date))].sort();
  const here = new Map<LocalDate, Set<string>>();
  for (const { id, workout_id: workoutId } of await db.all<{ id: string; workout_id: string }>(
    'SELECT id, workout_id FROM sets WHERE id GLOB ?', [`${idStart}*`])) {
    const date = workoutId.slice(-10);
    if (date < dates[0] || date > dates.at(-1)! || !isLocalDate(date)) continue;
    if (!here.has(date)) here.set(date, new Set());
    here.get(date)!.add(id);
  }
  const missing = [...here.keys()].filter((date) => ![...here.get(date)!].some((id) => inFile.has(id))).sort();
  if (missing.length * 2 <= here.size) return;

  // From all over the time that the file spans.
  const looked = missing.filter((_, i) => i % Math.ceil(missing.length / DAYS) === 0);
  const movesOf = (date: LocalDate): number[] => {
    const moves = new Set<number>();
    for (let away = -2; away <= 2; away++) {
      for (const { at, name, number } of starts.get(addDays(date, away))?.values() ?? []) {
        for (let minutes = -MOST_MINUTES; minutes <= MOST_MINUTES; minutes += STEP_MINUTES) {
          const moved = new Date(at + minutes * 60_000).toISOString();
          if (moved.startsWith(date) && here.get(date)!.has(`${idStart}${makeId(date, moved.slice(11, 16), name, number)}`)) moves.add(minutes);
        }
      }
    }
    return [...moves];
  };
  const moves = looked.map(movesOf);
  const isMoved = moves.flat().some((by) => moves.filter((day) => day.some((one) => Math.abs(one - by) <= SUMMER_MINUTES)).length * 2 > looked.length);
  if (!isMoved) return;
  const isSent = (await readImported(db))?.isSent;
  throw new NotFitnotesError('The workouts in this file are here already, at another time of day. That can come from a trip to another time zone. '
    + `They would come in twice${isSent ? ', and the online backup has the earlier import, so it can’t be taken back.' : '. To use this file, remove the import first.'}`);
}
