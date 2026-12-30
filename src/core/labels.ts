// Finds the name of a machine, and the exercises it is likely for, in the text read from its label.

/** One line of a label, or a part of one. `x` and `y` are where it starts and its middle, as if the label were level. */
export interface LabelLine { text: string; x: number; y: number; height: number }
export interface MachineLabel<T> {
  name: string;
  /** Up to five, the likeliest first. */
  types: T[];
}

const MOST_TYPES = 5;
const MOST_LINES = 3;

const BRANDS = [
  'Arsenal Strength', 'Atlantis', 'BH Fitness', 'Body-Solid', 'Bodymasters', 'Booty Builder', 'Cybex', 'Eleiko', 'Flex Fitness', 'Freemotion',
  'Gym80', 'Gymleco', 'Hammer Strength', 'Hoist', 'Hoist Fitness', 'Icarian', 'Impulse Fitness', 'Insignia Series', 'Johnson', 'Keiser',
  'Legend Fitness', 'Life Fitness', 'Magnum Fitness', 'Matrix', 'Matrix Fitness', 'MedX', 'Nautilus', 'Nebula Fitness', 'Newtech', 'Panatta',
  'Paramount', 'Precor', 'Prime Fitness', 'Rogue', 'Rogue Fitness', 'Signature Series', 'Spirit Fitness', 'Star Trac', 'Strive', 'Technogym',
  'True Fitness', 'TuffStuff', 'Watson',
];

/** What stands on a label beside the name: numbers of the maker, weights, warnings and instructions. */
const OTHER = new RegExp([
  /\b(s\/n|serial|model|part no|patent|patents|patented|made in|copyright|manufactured|www|https?)\b|\.com\b/,
  /\b(max|maximum|start|starting|total) (load|weight|user)\b|\bweight stack\b|\d ?(kg|lbs?)\b/,
  /\b(warning|caution|danger|notice|injury|death|risk|do not|never|always|read|keep|instructions?|adjust|muscles? (used|worked))\b/,
].map(({ source }) => source).join('|'), 'i');

/** Words in the names of machines, beside those of the types themselves. */
const WORDS = `abdominal abduction abductor adduction adductor arm assisted back belt bench bicep bridge butterfly calf chin converging deadlift
  decline delt deltoid diverging donkey drive dual extension flat fly flye forearm front functional glute grip hamstring horizontal hyperextension
  inner iso kick kneeling lateral linear loaded low lower lunge lying machine medial mid multi neck oblique outer over overhead pec pectoral pendulum
  pivot plate power prone pull pulley pullover pulldown pullup push quad quadricep rear reverse rotary rower rowing seated shrug side single sissy
  sled smith squat standing super thigh torso trainer trap twist upper vertical wide`.split(/\s+/);

/** Other words for the same, in names of types too. */
const SAME: Record<string, string> = {
  abduction: 'abductor', adduction: 'adductor', abdominal: 'ab', deltoid: 'delt', pectoral: 'pec', flye: 'fly',
};

/** What labels call the types. In this order, on names in lower case. */
const CALLED: [RegExp, string][] = [
  [/\bpull downs?\b/g, 'pulldown'],
  [/\bpush downs?\b/g, 'pushdown'],
  [/\biso lateral\b/g, 'plate loaded'],
  [/\b(rear (delts?|deltoids?)|reverse (fly|flye|butterfly))( (fly|flye|raise|machine))?\b/g, 'reverse pec deck'],
  [/\b((pecs?|pectorals?|chest) (fly|flye)|butterfly)\b/g, 'pec deck'],
  [/\bglute (drive|bridge)\b|\bhip (lift|bridge)\b/g, 'hip thrust'],
  [/\bouter thighs?\b/g, 'hip abductor'],
  [/\binner thighs?\b/g, 'hip adductor'],
  [/\b(overhead|military) press\b/g, 'shoulder press'],
  [/\bprone leg\b/g, 'lying leg'],
  [/\bhamstring curl\b/g, 'leg curl'],
  [/\barm curl\b/g, 'bicep curl'],
  [/\bcalf (extension|press)\b/g, 'calf raise'],
  [/\b(low|mid) row\b|\browing\b/g, 'seated row'],
];

const singular = (word: string): string => (/[^s]s$/.test(word) && word.length > 3 ? word.slice(0, -1) : word);
const letters = (text: string): string => text.toLowerCase().replace(/0/g, 'o').replace(/[^\p{L}\p{N}]/gu, '');
const plainWords = (text: string): string => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
const terms = (text: string): Set<string> => new Set(plainWords(text).split(' ').filter(Boolean).map(singular).map((word) => SAME[word] ?? word));

/** Whether they are as long and differ in one letter at most. */
function isNear(a: string, b: string): boolean {
  return a.length === b.length && [...a].filter((letter, at) => letter !== b[at]).length <= 1;
}

/** Without a brand at its start or end. */
function withoutBrand(words: string[]): string[] {
  for (const brand of BRANDS.map(letters).sort((a, b) => b.length - a.length)) {
    const isBrand = (some: string[]) => {
      const found = letters(some.join(''));
      return found === brand || (brand.length >= 6 && isNear(found, brand));
    };
    for (let count = 1; count <= Math.min(3, words.length); count++) {
      if (isBrand(words.slice(0, count))) return withoutBrand(words.slice(count));
      if (isBrand(words.slice(-count))) return withoutBrand(words.slice(0, -count));
    }
  }
  return words;
}

/** The parts when it is known words without the spaces, such as "chestpress". */
function split(word: string, isKnown: (word: string) => boolean): string[] | null {
  if (word === '') return [];
  for (let end = word.length; end >= 3; end--) {
    if (!isKnown(word.slice(0, end))) continue;
    const rest = split(word.slice(end), isKnown);
    if (rest) return [word.slice(0, end), ...rest];
  }
  return null;
}

/** Puts right what is often misread, where that gives a word that is known. */
function repaired(word: string, known: Set<string>): string {
  const isKnown = (one: string) => known.has(singular(one.toLowerCase()));
  if (isKnown(word)) return word;
  const isCapital = !/\p{Ll}/u.test(word);
  const lettersOnly = word.replace(/0/g, isCapital ? 'O' : 'o').replace(/1/g, isCapital ? 'I' : 'l').replace(/5/g, isCapital ? 'S' : 's');
  if (!/^\p{L}+$/u.test(lettersOnly)) return word;
  if (isKnown(lettersOnly)) return lettersOnly;
  const parts = split(lettersOnly, isKnown);
  if (parts) return parts.join(' ');
  if (word.length < 7) return word;
  const near = [...known].flatMap((one) => [one, `${one}s`]).filter((one) => isNear(one, lettersOnly.toLowerCase()));
  if (near.length !== 1) return word;
  return isCapital ? near[0].toUpperCase() : /^\p{Lu}/u.test(word) ? near[0][0].toUpperCase() + near[0].slice(1) : near[0];
}

/** What could be the name in a line, or nothing. */
function nameIn(text: string, known: Set<string>): string {
  if (OTHER.test(text)) return '';
  const found = withoutBrand(text.split(/\s+/).filter(Boolean)).map((word) => word.split('-').map((part) => repaired(part, known)).join('-'))
    // Numbers are of a model, unless they are an angle.
    .filter((word) => /^\d\d°$/.test(word) || !/\d/.test(word));
  // A sentence is no name.
  if (found.length > 6 || !found.some((word) => /\p{L}{2}|°/u.test(word))) return '';
  return found.join(' ');
}

/** Words that were read apart but stand on one line, from the top down. */
function rowsOf(lines: LabelLine[]): LabelLine[] {
  const rows: LabelLine[][] = [];
  for (const line of [...lines].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && line.y - row[0].y < Math.min(line.height, row[0].height) / 2) row.push(line);
    else rows.push([line]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    return { ...row[0], text: row.map(({ text }) => text).join(' '), height: Math.max(...row.map(({ height }) => height)) };
  });
}

/** The rows as one name. A row in capitals gets them only at the start of its words. */
function written(rows: string[]): string {
  const words = rows.flatMap((row) => (/\p{Ll}/u.test(row) ? row.split(' ') : row.split(' ').map((word) => {
    if (/^(AND|OR|OF|THE|WITH|FOR)$/.test(word)) return word.toLowerCase();
    // Short ones without a vowel are abbreviations.
    return word.split('-').map((part) => (/^[^AEIOUY]{1,3}$/.test(part) ? part : part.slice(0, 1) + part.slice(1).toLowerCase())).join('-');
  })));
  return words.join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}°)]+$/gu, '');
}

/** Whether a machine is loaded with plates says less than the rest. */
const weigh = (all: Iterable<string>): number => [...all].reduce((sum, word) => sum + (word === 'plate' || word === 'loaded' ? 0.2 : 1), 0);

function likelyTypes<T extends { name: string }>(name: string, types: T[]): T[] {
  const called = (text: string) => terms(CALLED.reduce((left, [pattern, type]) => left.replace(pattern, type), plainWords(text)));
  // One machine can be for two exercises.
  const wanted = [name, ...name.split(/[/&+]|\b(?:and|or)\b/i)].map(called);
  return types.map((type) => {
    const own = terms(type.name);
    own.delete('machine');
    return {
      type,
      score: Math.max(...wanted.map((some) => weigh([...own].filter((word) => some.has(word))) / weigh(new Set([...own, ...some])))),
    };
  }).filter(({ score }) => score >= 0.4).sort((a, b) => b.score - a.score).slice(0, MOST_TYPES).map(({ type }) => type);
}

/**
 * The name is the largest text that is not a brand, a number, a warning or an instruction, and names of exercises count for
 * more. Null when there is none. `types` has the most common ones first.
 */
export function readLabel<T extends { name: string }>(lines: LabelLine[], types: T[]): MachineLabel<T> | null {
  const known = new Set([...WORDS, ...types.flatMap(({ name }) => plainWords(name).split(' ').map(singular))].filter((word) => word.length > 1));
  const isKnown = (text: string) => plainWords(text).split(' ').some((word) => known.has(singular(word)));
  const names = (some: LabelLine[]) => some.map((line) => ({ ...line, text: nameIn(line.text, known) })).filter(({ text }) => text !== '');
  // Rows once more, for a brand or a sentence that was read in parts.
  const rows = names(rowsOf(names(lines))).filter(({ text }) => /\p{L}{2}/u.test(text));
  const weight = (row: LabelLine) => row.height * (isKnown(row.text) ? 3 : 1);
  const best = rows.reduce<LabelLine | null>((most, row) => (most && weight(most) >= weight(row) ? most : row), null);
  if (!best) return null;

  // The lines around it that are about as large, but no brand that is not in the list.
  const belongs = (row: LabelLine | undefined, next: LabelLine) => row !== undefined && Math.abs(row.y - next.y) < best.height * 2
    && Math.min(row.height, best.height) / Math.max(row.height, best.height) >= 0.7 && isKnown(row.text) === isKnown(best.text);
  let from = rows.indexOf(best);
  let to = from;
  while (to - from + 1 < MOST_LINES && belongs(rows[from - 1], rows[from])) from--;
  while (to - from + 1 < MOST_LINES && belongs(rows[to + 1], rows[to])) to++;
  const name = written(rows.slice(from, to + 1).map(({ text }) => text));
  return { name, types: likelyTypes(name, types) };
}
