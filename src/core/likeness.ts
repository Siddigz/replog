// How much alike two names of exercises are.

function singular(word: string): string {
  if (/(ss|ch|sh|x)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('flyes')) return word.slice(0, -2);
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/[^s]s$/.test(word)) return word.slice(0, -1);
  return word;
}

// Movements that are written as one word, two words or with a hyphen.
const COMPOUNDS = /\b(chin|pull|push|sit|step) (ups?|downs?)\b|\b(dead) (hangs?|lifts?)\b/g;

/** A name as a set of lower-case words, with plurals, compounds and a common misspelling made alike. */
export function words(name: string): Set<string> {
  const plain = name.toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
  const found = plain.replace(COMPOUNDS, (pair) => pair.replace(' ', '')).split(' ').filter(Boolean);
  return new Set(found.map(singular).map((word) => (word === 'dumbell' ? 'dumbbell' : word)));
}

/** Shared words divided by all distinct words of both names. */
export function likeness(a: Set<string>, b: Set<string>): number {
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared === 0 ? 0 : shared / (a.size + b.size - shared);
}
