// Finds the name of a machine, and the exercises it is likely for, in the text read from its label.

/** One line of a label, or a part of one. `left`, `right` and `y`, its middle, are as if the label were level. */
export interface LabelLine { text: string; left: number; right: number; y: number; height: number }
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

/** What stands on a label beside the name, in English and French: numbers of the maker, weights, warnings and instructions. */
const OTHER = new RegExp([
  /\b(s\/n|serial|model|modele|(no|numero) de serie|part no|patent|patents|patented|brevets?|made in|fabrique|copyright|manufactured|www|https?)\b/,
  /\.com\b|\b(max|maximum|maximal|maximale|start|starting|total) (load|weight|user)\b|\bweight stack\b|\d ?(kg|lbs?)\b/,
  /\b(charge|poids) (max|maximum|maximale?|totale?)\b/,
  /\b(warning|caution|danger|notice|injury|death|risk|do not|never|always|read|keep|instructions?|adjust|muscles? (used|worked))\b/,
  /\b(avertissement|attention|mise en garde|blessures?|risques?|ne pas|ne jamais|jamais|toujours|lire|lisez|consignes?|ajuste[rz]|reglez|regler)\b/,
  /\b(start|stop|arret|depart|muscles? sollicites?)\b/,
].map(({ source }) => source).join('|'), 'i');

/** Words in the names of machines, beside those of the types themselves. */
const WORDS = `abdominal abduction abductor adduction adductor arm assisted back belt bench bicep bridge butterfly calf chin converging deadlift
  decline delt deltoid diverging donkey drive dual extension flat fly flye forearm front functional glute grip hamstring horizontal hyperextension
  inner iso kick kneeling lateral linear loaded low lower lunge lying machine medial mid multi neck oblique outer over overhead pec pectoral pendulum
  pivot plate power prone pull pulley pullover pulldown pullup push quad quadricep rear reverse rotary rower rowing seated shrug side single sissy
  sled smith squat standing super thigh torso trainer trap twist upper vertical wide`.split(/\s+/);

/** Words of names that are in both languages. */
const BOTH = new Set(`abdominal abduction adduction bicep cable convergent decline divergent dorsal double extension horizontal incline lateral machine
  pectoral quadricep rotation traction tricep vertical`.split(/\s+/));

/** French words on labels, without accents. */
const FRENCH = new Set(`a abdominale abdominaux abducteur adducteur allonge allongee arriere assis assise assiste assistee au aux avant avec barre bas basse
  bassin bras ceinture cheville convergente couche couchee croise croisee cuisse d de debout declinee deltoide des developpe divergente dorsale dorsaux dos du ecarte
  elevation en epaule et exterieur fente fessier flexion genou guidee hanche haussement haut haute horizontale inclinee interieur inverse inversee ischio jambe jambier l
  la laterale les leve levee lombaire militaire mollet nuque oiseau papillon par pendulaire pectorale pectoraux posterieur poitrine pour poulie poussee presse pupitre
  rame rameur repulsion rotative souleve soulevee sur tirage torse torsion tronc unilaterale verticale`.split(/\s+/));

/** What is done. These say little without the part of the body, which stands before them in English. */
const NEEDS_MUSCLE = new Set(['press', 'extension', 'curl', 'raise', 'fly', 'flye', 'abduction', 'adduction', 'abductor', 'adductor', 'crunch']);
const EXERCISES = new Set([...NEEDS_MUSCLE, ...`bridge chin chinup climber crossover deck dip drive hyperextension kickback lunge pulldown pullover pullup pushdown
  row rower rowing shrug squat thrust traction twist developpe ecarte elevation flexion papillon poussee presse rame rameur repulsion souleve tirage`.split(/\s+/)]);
/** Parts of the body, which labels also list under the name. */
const MUSCLES = new Set(`ab abdominal abdominaux arm back bicep bras calf calve chest core cuisse delt deltoid deltoide dorsaux dos epaule fessier forearm glute hamstring
  hip jambe lat leg mollet oblique pec pectoral pectoraux poitrine quad quadricep shoulder thigh trap tricep`.split(/\s+/));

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
  [/\barm extension\b/g, 'tricep extension'],
  [/\bglute extension\b/g, 'glute kickback'],
  [/\b(assisted )?(chin|pullup) dip( assist(ed)?)?\b|\b(assisted )?dip (chin|pullup)( assist(ed)?)?\b/g, 'dip'],
  [/\bvertical traction\b/g, 'lat pulldown'],
  [/\b(low|mid) row\b|\browing\b/g, 'seated row'],
];

/** What French labels call the types, on names without accents. In this order. */
const TRANSLATED: [RegExp, string][] = [
  [/\bischios?( jambiers?)?\b/g, 'jambes'],
  [/\bpresse (a |aux |des |pour )?(les )?(jambes?|cuisses?)\b/g, 'leg press'],
  [/\b(presse|developpe) (des |aux |pour )?(les )?(pectorale?|pectoraux|poitrine|couchee?)\b/g, 'chest press'],
  [/\b(presse|developpe) (des |aux |pour )?(les )?(militaire|epaules?)\b/g, 'shoulder press'],
  [/\b(presse|developpe) inclinee?\b/g, 'incline press'],
  [/\b((elevation|extension|flexion) (des )?)?mollets?\b/g, 'calf raise'],
  [/\bextension (des )?(jambes?|quadriceps|genoux?)\b/g, 'leg extension'],
  [/\bflexion (des )?(jambes?|genoux?)\b/g, 'leg curl'],
  [/\bflexion (des |du )?(bras|biceps)\b/g, 'biceps curl'],
  [/\bextension (des |du )?(bras|triceps)\b/g, 'triceps extension'],
  [/\b(abduction|abducteurs?)( (des |de la )?hanches?)?\b/g, 'hip abductor'],
  [/\b(adduction|adducteurs?)( (des |de la )?hanches?)?\b/g, 'hip adductor'],
  [/\btirage (horizontal|assis|bas)\b|\brameur\b|\brame\b/g, 'seated row'],
  [/\btirage (vertical|dorsal|haut|poitrine|a la poitrine)\b|\btraction verticale\b/g, 'lat pulldown'],
  [/\b(elevations?|levees?) laterales?\b/g, 'lateral raise'],
  [/\b(deltoides? (posterieurs?|arrieres?)|oiseau|(ecarte|papillon) inversee?)\b/g, 'reverse pec deck'],
  [/\b(ecartes?|papillon)( (des )?(pectorale?|pectoraux))?\b/g, 'pec deck'],
  [/\b(poussee|souleve|extension) (des |de |du )?(hanches?|bassin|fessiers?)\b/g, 'hip thrust'],
  [/\b(flexion abdominale|abdominaux)\b/g, 'ab crunch'],
  [/\brepulsion\b/g, 'dip'],
  [/\bassise?\b/g, 'seated'],
  [/\bdebout\b/g, 'standing'],
  [/\b(allongee?|couchee?)\b/g, 'lying'],
];

const singular = (word: string): string => (/[^s]s$/.test(word) && word.length > 3 ? word.slice(0, -1) : word);
/** Without accents, as capitals often are on a label. */
const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '');
const letters = (text: string): string => text.toLowerCase().replace(/0/g, 'o').replace(/[^\p{L}\p{N}]/gu, '');
const plainWords = (text: string): string => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
/** The words that count, with "pull-over" as "pullover". */
const terms = (text: string): Set<string> => new Set(plainWords(text).replace(/\b(pull|push|chin|dead|kick) (over|down|up|lift|back)(?=s?\b)/g, '$1$2').split(' ').filter(Boolean).map(singular).map((word) => SAME[word] ?? word));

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

const isIn = (words: Set<string>, word: string): boolean => words.has(word) || words.has(singular(word));
/** The words in a word, such as the two of "iso-lateral", without accents. */
const parts = (text: string): string[] => plain(text.toLowerCase()).match(/[\p{L}\p{N}]+/gu) ?? [];
const isFrench = (word: string): boolean => plain(word) !== word || parts(word).some((part) => isIn(FRENCH, part));

/** Puts right what is often misread, where that gives a word that is known. */
function repaired(word: string, known: Set<string>): string {
  const isKnown = (one: string) => isIn(known, one.toLowerCase());
  if (isKnown(word) || isFrench(word)) return word;
  const isCapital = !/\p{Ll}/u.test(word);
  const lettersOnly = word.replace(/0/g, isCapital ? 'O' : 'o').replace(/1/g, isCapital ? 'I' : 'l').replace(/5/g, isCapital ? 'S' : 's');
  if (!/^\p{L}+$/u.test(lettersOnly)) return word;
  if (isKnown(lettersOnly) || isFrench(lettersOnly)) return lettersOnly;
  const apart = split(lettersOnly, isKnown);
  if (apart) return apart.join(' ');
  if (word.length < 7) return word;
  // Not the last letter, which is what differs in French: "laterale" is not "laterals".
  const near = [...known].flatMap((one) => [one, `${one}s`])
    .filter((one) => isNear(one, lettersOnly.toLowerCase()) && one.at(-1) === lettersOnly.at(-1)!.toLowerCase());
  if (near.length !== 1) return word;
  return isCapital ? near[0].toUpperCase() : /^\p{Lu}/u.test(word) ? near[0][0].toUpperCase() + near[0].slice(1) : near[0];
}

/** What could be of the name in a line. Empty for a line of something else. */
function cleaned(text: string, known: Set<string>): string {
  if (OTHER.test(plain(text))) return '';
  return withoutBrand(text.replace(/[/|•·]/g, ' $& ').split(/\s+/).filter(Boolean))
    .map((word) => word.split('-').map((part) => repaired(part, known)).join('-'))
    // Numbers are of a model, unless they are an angle.
    .filter((word) => /^\d\d°$/.test(word) || !/\d/.test(word)).join(' ');
}

const endsWell = (text: string): boolean => isIn(EXERCISES, parts(text).at(-1) ?? '');
const inOneColumn = (a: LabelLine, b: LabelLine): boolean => Math.min(a.right, b.right) > Math.max(a.left, b.left);
const isMuscles = (text: string): boolean => parts(text).every((part) => isIn(MUSCLES, part) || part === 'and' || part === 'et');

/** Words that were read apart but stand together on one line, from the top down. */
function joined(lines: LabelLine[]): LabelLine[] {
  const french = lines.filter(({ text }) => text.split(' ').some(isFrench));
  // "Extension" can be French, when "des mollets" is under it and not under what stands beside it.
  const goesOnInFrench = (one: LabelLine, other: LabelLine) => parts(one.text).every((part) => isIn(BOTH, part))
    && french.some((line) => Math.abs(line.y - one.y) < one.height * 2 && inOneColumn(line, one) && !inOneColumn(line, other));
  const isOneName = (last: LabelLine, line: LabelLine) => !endsWell(last.text) && (!isMuscles(last.text) || isIn(EXERCISES, parts(line.text)[0]))
    && !goesOnInFrench(last, line) && !goesOnInFrench(line, last);
  const rows: LabelLine[][] = [];
  for (const line of [...lines].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && line.y - row[0].y < Math.min(line.height, row[0].height) / 2) row.push(line);
    else rows.push([line]);
  }
  return rows.flatMap((row) => {
    const whole: LabelLine[] = [];
    const isEnglish = !row.some((line) => french.includes(line));
    for (const line of row.sort((a, b) => a.left - b.left)) {
      const last = whole.at(-1);
      // What stands further apart is another column. French can stand closer to English than the words of one name do.
      const most = last && isEnglish && isOneName(last, line) ? 1.2 : 0.7;
      if (!last || line.left - last.right > Math.min(line.height, last.height) * most) whole.push({ ...line });
      else Object.assign(last, { text: `${last.text} ${line.text}`, right: Math.max(last.right, line.right), height: Math.max(last.height, line.height) });
    }
    return whole;
  });
}

const isSame = (a: string, b: string): boolean => {
  const [one, other] = [terms(a), terms(b)];
  return one.size === other.size && [...one].every((word) => other.has(word));
};
const JOINS = new Set(['a', 'au', 'aux', 'd', 'de', 'des', 'du', 'pour']);

interface Row extends LabelLine { language: 'english' | 'french' | 'both' }

/** A line, or each language in it. */
function languages(row: LabelLine, known: Set<string>): Row[] {
  const isEnglish = (word: string) => !isFrench(word) && parts(word).some((part) => isIn(known, part) && !isIn(BOTH, part));
  const cut = (words: string[]): { words: string[]; language: Row['language'] }[] => {
    if (words.length === 0) return [];
    // "Hip abduction abduction des hanches", or "pullover pull-over".
    const twice = words.findIndex((word, at) => at > 0 && parts(word).length > 0
      && (parts(word).join() === parts(words[at - 1]).join() || isSame(words.slice(0, at).join(' '), words.slice(at).join(' '))));
    if (twice > 0) return [...cut(words.slice(0, twice)), ...cut(words.slice(twice))];
    const french = words.map(isFrench);
    const english = words.map(isEnglish);
    if (!english.includes(true)) {
      return [{ words, language: french.includes(true) ? 'french' : words.some((word) => parts(word).some((part) => isIn(BOTH, part))) ? 'both' : 'english' }];
    }
    if (!french.includes(true)) return [{ words, language: 'english' }];
    let at: number;
    if (english.lastIndexOf(true) < french.indexOf(true)) {
      at = french.indexOf(true);
      // "Calf raise extension des mollets", but "leg extension des jambes".
      if (endsWell(words[english.lastIndexOf(true)])) at = english.lastIndexOf(true) + 1;
    } else if (french.lastIndexOf(true) < english.indexOf(true)) {
      at = english.indexOf(true);
      // "Tirage vertical lat pulldown", but "presse inclinée incline press".
      if (words.length - at === 1) at = french.lastIndexOf(true) + 1;
    } else return [{ words: words.filter((_, i) => !french[i]), language: 'english' }];
    return [...cut(words.slice(0, at)), ...cut(words.slice(at))];
  };

  const found: Row[] = [];
  let mark = '';
  for (const chunk of row.text.split(/ ?([/|•·]) ?/)) {
    if (/^[/|•·]$/.test(chunk)) {
      mark = ` ${chunk} `;
      continue;
    }
    for (const { words, language } of cut(chunk.split(' ').filter(Boolean))) {
      const text = words.join(' ');
      const before = found.find((one) => (one.language === 'french') === (language === 'french'));
      if (!before) found.push({ ...row, text: found.length === 0 ? mark.trimStart() + text : text, language });
      // The French "extension triceps" after the English "triceps extension".
      else if (isSame(before.text, text)) before.text = endsWell(before.text) ? before.text : text;
      // What is left of "squat à ceinture" says nothing new.
      else if ([...terms(text)].every((word) => terms(before.text).has(word))) continue;
      else Object.assign(before, { text: `${before.text}${mark || ' '}${text}`, language: before.language === language ? language : 'english' });
      mark = '';
    }
  }
  // One at the end goes on in the next row.
  if (found.length === 1) found[0].text += mark.trimEnd();
  // A sentence is no name.
  return found.filter(({ text }) => text.split(' ').filter((word) => /\p{L}/u.test(word)).length <= 6 && /\p{L}{2}/u.test(text));
}

const isAsLarge = (a: LabelLine, b: LabelLine): boolean => Math.min(a.height, b.height) / Math.max(a.height, b.height) >= 0.7;

/** The rows of the language to take the name from, which is English where there is any. */
function inOneLanguage(rows: Row[], known: Set<string>): { rows: Row[]; isEnglish: boolean } {
  // "Extension" over "des jambes" is French, and so is "triceps" under "extension des".
  const sorted = rows.map((row): Row => {
    const goesOn = (one: Row) => one.language === 'french' && inOneColumn(one, row) && isAsLarge(one, row) && Math.abs(one.y - row.y) < row.height * 2
      && (one.y > row.y ? JOINS.has(parts(one.text)[0]) : JOINS.has(parts(one.text).at(-1) ?? ''));
    return row.language === 'both' && rows.some(goesOn) ? { ...row, language: 'french' } : row;
  });
  const rest = sorted.filter(({ language }) => language !== 'french').map(({ text }) => text);
  const all = parts(rest.join(' '));
  const isExercise = all.some((part) => isIn(EXERCISES, part));
  const isEnglish = rest.length === sorted.length || (terms(all.join(' ')).size > 1 && isExercise)
    || rest.some((text) => !isMuscles(text) && parts(text).some((part) => isIn(known, part) && !isIn(BOTH, part)));
  return { rows: sorted.filter(({ language }) => language !== (isEnglish ? 'french' : 'english')), isEnglish };
}

/** The rows as one name. A row in capitals gets them only at the start of its words, and French only at the start. */
function written(rows: string[], isEnglish: boolean): string {
  const trimmed = (text: string) => text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}°)]+$/gu, '');
  if (!isEnglish) {
    const text = trimmed(rows.join(' '));
    return /\p{Ll}/u.test(text) ? text : text.slice(0, 1) + text.slice(1).toLowerCase();
  }
  return trimmed(rows.flatMap((row) => (/\p{Ll}/u.test(row) ? row.split(' ') : row.split(' ').map((word) => {
    if (/^(AND|OR|OF|THE|WITH|FOR)$/.test(word)) return word.toLowerCase();
    // Short ones without a vowel are abbreviations.
    return word.split('-').map((part) => (/^[^AEIOUY]{1,3}$/.test(part) ? part : part.slice(0, 1) + part.slice(1).toLowerCase())).join('-');
  }))).join(' '));
}

/** Whether a machine is loaded with plates says less than the rest. */
const weigh = (all: Iterable<string>): number => [...all].reduce((sum, word) => sum + (word === 'plate' || word === 'loaded' ? 0.2 : 1), 0);

function likelyTypes<T extends { name: string }>(name: string, isEnglish: boolean, types: T[]): T[] {
  const replaced = (text: string, all: [RegExp, string][]) => all.reduce((left, [pattern, by]) => left.replace(pattern, by), text);
  const inEnglish = (text: string) => replaced(parts(text).join(' '), TRANSLATED).split(' ').filter((word) => !isFrench(word)).join(' ');
  const called = (text: string) => terms(replaced(isEnglish ? plainWords(text) : inEnglish(text), CALLED));
  // One machine can be for two exercises.
  const wanted = [name, ...name.split(/[/&+]|\b(?:and|or)\b/i)].map(called);
  for (const some of wanted) some.delete('machine');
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
 * more. In English when it is there in French too. Null when there is none. `types` has the most common ones first.
 */
export function readLabel<T extends { name: string }>(lines: LabelLine[], types: T[]): MachineLabel<T> | null {
  const known = new Set([...WORDS, ...types.flatMap(({ name }) => plainWords(name).split(' ').map(singular))].filter((word) => word.length > 1));
  const clean = (some: LabelLine[]) => some.map((line) => ({ ...line, text: cleaned(line.text, known) })).filter(({ text }) => text !== '');
  // Once more when joined, for a brand or a warning that was read in parts.
  const all = clean(joined(clean(lines))).flatMap((row) => languages(row, known));
  const { rows: found, isEnglish } = inOneLanguage(all, known);
  // Without those that another one says in full, such as what is left of "squat pendulaire" beside "pendulum squat".
  const rows = found.filter((row) => !found.some((one) => isAsLarge(one, row)
    && terms(one.text).size > terms(row.text).size && [...terms(row.text)].every((word) => terms(one.text).has(word))));

  const isKnown = (row: LabelLine) => parts(row.text).some((part) => isIn(known, part) || isIn(FRENCH, part));
  const isExercise = (row: LabelLine) => parts(row.text).some((part) => isIn(EXERCISES, part));
  // Muscles are listed beside the name of an exercise. Without one they can be the name.
  const isList = (row: LabelLine) => isMuscles(row.text) && rows.some(isExercise);
  const weight = (row: LabelLine) => row.height * (isExercise(row) ? 4 : isKnown(row) ? 3 : 1) * (endsWell(row.text) ? 1.3 : 1);
  const best = rows.filter((row) => !isList(row)).reduce<LabelLine | null>((most, row) => (most && weight(most) >= weight(row) ? most : row), null);
  if (!best) return null;

  // One part of the body over what is no name yet, such as "supported row" or "ham raise".
  const isRest = (row: LabelLine, next: LabelLine) => {
    const [first] = parts(next.text);
    return MUSCLES.has(parts(row.text).join(' ')) && (first === 'supported' || first === 'ham' || !isIn(known, first)) && rows.filter(isExercise).length === 1;
  };

  // The lines around it that are about as large, but no brand that is not in the list.
  const name = [best];
  const belongs = (row: LabelLine | undefined, next: LabelLine, isAbove: boolean): row is LabelLine => {
    if (!row || !isAsLarge(row, best) || isKnown(row) !== isKnown(best)) return false;
    const between = all.filter((one) => !rows.some(({ y }) => y === one.y) && (one.y - row.y) * (one.y - next.y) < 0).length;
    if (Math.abs(row.y - next.y) >= best.height * (2 + between * 1.5)) return false;
    // "Chest" over "press" or "supported row", or "jambes" under "presse à".
    if (isList(row)) return isEnglish ? isAbove && (isIn(NEEDS_MUSCLE, parts(next.text)[0]) || isRest(row, next)) : !isAbove && (JOINS.has(parts(next.text).at(-1)!) || parts(next.text).length === 1);
    const [more, sofar] = [terms(row.text), terms(name.map(({ text }) => text).join(' '))];
    return ![...more].every((word) => sofar.has(word));
  };
  const near = (row: LabelLine) => rows.filter((one) => one !== row && inOneColumn(one, row));
  while (name.length < MOST_LINES) {
    const above = near(name[0]).filter(({ y }) => y < name[0].y).at(-1);
    if (!belongs(above, name[0], true)) break;
    name.unshift(above);
  }
  while (name.length < MOST_LINES) {
    const last = name.at(-1)!;
    const below = near(last).find(({ y }) => y > last.y);
    if (!belongs(below, last, false)) break;
    name.push(below);
  }
  const text = written(name.map((row) => row.text), isEnglish);
  return { name: text, types: likelyTypes(text, isEnglish, types) };
}
