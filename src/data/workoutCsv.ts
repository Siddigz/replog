// Reads the CSV files of Strong and Hevy into what the import from FitNotes takes. What a file says in a way that is not known
// is refused or named, and never guessed.
import { isLocalDate } from '../core/dates';
import type { LocalDate } from '../core/types';
import { convert } from '../core/units';
import { BadRow, NotFitnotesError, check, reader } from './fitnotes';
import type { FitnotesData, OtherApp } from './fitnotes';

/** The rows of a CSV file, without the empty ones. Quotes can hold the delimiter, line ends and doubled quotes. */
export function csvRows(text: string): string[][] {
  const plain = text.replace(/^\uFEFF/, '');
  // No name of a column has either.
  const delimiter = /^[^\r\n]*;/.test(plain) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let isQuoted = false;
  const endField = (): void => {
    row.push(field);
    field = '';
  };
  const endRow = (): void => {
    endField();
    if (row.length > 1 || row[0].trim() !== '') rows.push(row);
    row = [];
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
  if (field !== '' || row.length > 0) endRow();
  return rows;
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

const pad = (number: number | string): string => String(number).padStart(2, '0');

// The first letters of the months in English, Italian, Spanish, French, German and Portuguese. None stands for two months.
const MONTHS = [
  ['jan', 'gen', 'ene', 'jän'], ['feb', 'fév', 'fev'], ['mar', 'mär'], ['apr', 'abr', 'avr'], ['may', 'mag', 'mai'], ['jun', 'giu', 'juin'],
  ['jul', 'lug', 'juil'], ['aug', 'ago', 'aoû'], ['sep', 'set'], ['oct', 'ott', 'okt', 'out'], ['nov'], ['dec', 'dic', 'déc', 'dez'],
];

/** Such as "30 Jun 2025, 19:56" or "Oct 1, 2026, 8:28 PM", by the language of the phone it came from. */
function hevyMoment(text: string): { date: LocalDate; time: string } {
  const found = /^(?:(?<day>\d{1,2})\s+(?<month>\p{L}+)\.?|(?<month2>\p{L}+)\.?\s+(?<day2>\d{1,2}),)\s+(?<year>\d{4}),?\s+(?<hour>\d{1,2}):(?<minute>[0-5]\d)(?:\s*(?<half>[AP])M)?$/iu
    .exec(text.trim().normalize('NFC'))?.groups;
  if (!found) throw new BadRow('date');
  const word = (found.month ?? found.month2).toLowerCase();
  const month = MONTHS.findIndex((starts) => starts.some((start) => word.startsWith(start))) + 1;
  const date = `${found.year}-${pad(month)}-${pad(found.day ?? found.day2)}`;
  const hour = Number(found.hour);
  check(isLocalDate(date) && (found.half ? hour >= 1 && hour <= 12 : hour <= 23), 'date');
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
      check(isLocalDate(date), 'date');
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
  const [heading = [], ...lines] = csvRows(text);
  const columns = heading.map((name) => name.trim());
  const format = FORMATS.find(({ has }) => has.every((name) => columns.includes(name)));
  if (!format) return null;

  const { app, title } = format;
  const [weightColumn, ...moreWeights] = Object.keys(format.weights).filter((name) => columns.includes(name));
  const missing = [...format.needs.filter((name) => !columns.includes(name)), ...(weightColumn ? [] : ['weight'])];
  if (missing.length > 0) throw new NotFitnotesError(`This file of ${title} lacks a column that RepLog needs: ${missing.join(', ')}.`);
  if (moreWeights.length > 0 || new Set(columns).size < columns.length) {
    throw new NotFitnotesError(`This file of ${title} has two columns for the same thing, so RepLog cannot tell which is right.`);
  }
  const hasUnits = weightColumn === 'Weight' && columns.includes('Weight Unit');
  const known = [...format.has, ...format.needs, weightColumn, ...format.distances, ...format.others];

  const { read, refuse } = reader();
  const rows = read(lines.map((cells) => ({ cells })), ({ cells }) => {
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
  refuse(`RepLog cannot read this file of ${title}`);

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
      reps: isTimed || isWithoutReps ? null : reps, seconds: isTimed && !isWithoutTime ? seconds : null,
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
