// Imports a FitNotes backup into a database held in memory and prints what it found.
// Only a temporary copy of the file is opened, and nothing else is written.
// Usage: node scripts/try-fitnotes.ts <path to a .fitnotes file>
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Candidate } from '../src/core/next';

// The app's imports have no file extensions and its JSON imports no attributes, which plain Node needs.
registerHooks({
  resolve(specifier, context, nextResolve) {
    const extensionless = specifier.startsWith('.') && !/\.(ts|json)$/.test(specifier);
    return nextResolve(extensionless ? `${specifier}.ts` : specifier, context);
  },
  load(url, context, nextLoad) {
    if (!url.endsWith('.json')) return nextLoad(url, context);
    return { format: 'module', source: `export default ${readFileSync(new URL(url), 'utf8')}`, shortCircuit: true };
  },
});

const { importFitnotes, matchExercises, readFitnotes } = await import('../src/data/fitnotes');
const { openNodeDb } = await import('../src/data/nodeDb');
const { migrate } = await import('../src/data/schema');
const { createStore } = await import('../src/data/store');

const [file] = process.argv.slice(2);
if (!file) {
  console.error('Usage: node scripts/try-fitnotes.ts <path to a .fitnotes file>');
  process.exit(1);
}

// The backup is private, so its copy lasts only until it has been read, even if the run is stopped.
const directory = mkdtempSync(join(tmpdir(), 'replog-fitnotes-'));
const removeCopy = (): void => rmSync(directory, { recursive: true, force: true });
const stop = (signal: NodeJS.Signals): void => {
  removeCopy();
  process.exit(signal === 'SIGINT' ? 130 : 143);
};
process.on('SIGINT', stop).on('SIGTERM', stop);

let data;
try {
  const copy = join(directory, 'backup.fitnotes');
  copyFileSync(file, copy);
  data = await readFitnotes(openNodeDb(copy));
} finally {
  removeCopy();
}
// Lets a signal that came while reading be handled, then leaves signals to stop the run as usual.
await new Promise((resolve) => setImmediate(resolve));
process.off('SIGINT', stop).off('SIGTERM', stop);

const target = openNodeDb();
await migrate(target);
let ids = 0;
await createStore(target, { now: () => Date.now(), newId: () => `id-${++ids}` }).seedLibrary();
const library = (await target.all<{ id: string; name: string; common: number }>(
  'SELECT id, name, common FROM exercises'))
  .map((exercise): Candidate => ({ ...exercise, primary: [], secondary: [] }));
const names = new Map(library.map(({ id, name }) => [id, name]));

const matches = matchExercises(data, library);
// Only sure matches are taken; the rest come in as new exercises.
const choices = new Map(matches.map((m) => [m.fitnotesId, m.sure ? m.exerciseId! : 'new']));
const added = await importFitnotes(target, data, choices, Intl.DateTimeFormat().resolvedOptions().timeZone);

const sure = matches.filter((m) => m.sure).length;
const unmatched = matches.filter((m) => m.exerciseId === null).length;
console.log(`Sets: ${added.sets}`);
console.log(`Body weights: ${added.bodyWeights}`);
console.log(`Exercises: ${matches.length}`);
console.log(`Sure: ${sure}, unsure: ${matches.length - sure - unmatched}, unmatched: ${unmatched}`);
console.log('\nFitNotes name | sets | library name | match');
const sets = new Map(data.exercises.map((e) => [e.id, e.sets]));
for (const { fitnotesId, name, exerciseId, sure: certain } of matches) {
  const found = exerciseId === null ? 'none' : names.get(exerciseId);
  const how = exerciseId === null ? '-' : certain ? 'sure' : 'unsure';
  console.log(`${name} | ${sets.get(fitnotesId)} | ${found} | ${how}`);
}
