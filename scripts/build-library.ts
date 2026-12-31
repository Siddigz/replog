// Turns the ids in src/library/picks.json into src/library/exercises.json.
// Usage: node scripts/build-library.ts <path to free-exercise-db's exercises.json>
import { readFileSync, writeFileSync } from 'node:fs';
import type { Kind, Measure, Muscle, Unit } from '../src/core/types';
import { withRevisions } from './libraryRevisions.ts';
import type { Revisions } from './libraryRevisions.ts';

interface SourceExercise {
  id: string;
  name: string;
  category: string;
  equipment: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  images: string[];
}

interface Exercise {
  id: string;
  name: string;
  kind: Kind;
  measure: Measure;
  primary_muscles: Muscle[];
  secondary_muscles: Muscle[];
  bar_weight: number | null;            // null for the default bar
  bar_unit: Unit | null;
  everywhere: boolean;
  common: number;                       // 1 is the most common
  image: string | null;
  revised?: number;                     // how often it was corrected since it was added
}

/** The part that a pick can change. The rest follows from the source or the order of the picks. */
type Entry = Omit<Exercise, 'everywhere' | 'common' | 'bar_weight' | 'bar_unit' | 'revised'>;

/** An id, an id with changes to the source entry, or a whole exercise that the source lacks. */
type Pick = string | ({ id: string } & Partial<Entry>);

const KINDS: Record<string, Kind> = {
  'barbell': 'barbell',
  'e-z curl bar': 'barbell',
  'dumbbell': 'dumbbell',
  'body only': 'bodyweight',
  'machine': 'machine',
  'cable': 'cable',
  'bands': 'other',
  'exercise ball': 'other',
  'foam roll': 'other',
  'kettlebells': 'other',
  'medicine ball': 'other',
  'other': 'other',
};

const EZ_BAR = { bar_weight: 20, bar_unit: 'lb' } as const;          // they vary, and this is a common one

const ALL_KINDS: Record<Kind, true> = {
  barbell: true, dumbbell: true, bodyweight: true, machine: true, cable: true, other: true,
};
const MEASURES: Record<Measure, true> = { reps: true, time: true };

const MUSCLES: Record<Muscle, true> = {
  abdominals: true, abductors: true, adductors: true, biceps: true, calves: true, chest: true,
  forearms: true, glutes: true, hamstrings: true, lats: true, 'lower back': true, 'middle back': true,
  neck: true, quadriceps: true, shoulders: true, traps: true, triceps: true,
};

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function check(id: string, what: string, value: string, allowed: Record<string, true>): void {
  if (!Object.hasOwn(allowed, value)) fail(`${id}: unknown ${what} "${value}"`);
}

function fromSource(source: SourceExercise): Entry {
  const { id, name, category, equipment } = source;
  if (category === 'stretching' || category === 'cardio') fail(`${id}: ${category} exercises are left out`);
  if (equipment === null || !Object.hasOwn(KINDS, equipment)) fail(`${id}: unknown equipment "${equipment}"`);
  return {
    id,
    name,
    kind: KINDS[equipment],
    measure: 'reps',
    primary_muscles: source.primaryMuscles as Muscle[],          // checked with the overrides
    secondary_muscles: source.secondaryMuscles as Muscle[],
    image: source.images[0] ?? null,
  };
}

const sourcePath = process.argv[2] ?? fail('Usage: node scripts/build-library.ts <exercises.json>');
const source: SourceExercise[] = JSON.parse(readFileSync(sourcePath, 'utf8'));
const picks: Pick[] = JSON.parse(readFileSync(new URL('../src/library/picks.json', import.meta.url), 'utf8'));
const byId = new Map(source.map((exercise) => [exercise.id, exercise]));

const exercises = picks.map((pick, i): Exercise => {
  const changes = typeof pick === 'string' ? { id: pick } : pick;
  const found = byId.get(changes.id);
  const entry = { ...(found && fromSource(found)), ...changes };
  const { id, name, kind, measure, primary_muscles, secondary_muscles, image } = entry;
  if (!name || !kind || !measure || !primary_muscles || !secondary_muscles || image === undefined) {
    fail(`${id}: not in the source, and picks.json does not give it in full`);
  }
  check(id, 'kind', kind, ALL_KINDS);
  check(id, 'measure', measure, MEASURES);
  if (primary_muscles.length === 0) fail(`${id}: no primary muscle`);
  for (const muscle of [...primary_muscles, ...secondary_muscles]) check(id, 'muscle', muscle, MUSCLES);
  return {
    id, name, kind, measure, primary_muscles, secondary_muscles,
    ...(found?.equipment === 'e-z curl bar' && kind === 'barbell' ? EZ_BAR : { bar_weight: null, bar_unit: null }),
    everywhere: kind !== 'machine' && kind !== 'cable',
    common: i + 1,
    image,
  };
});

const target = new URL('../src/library/exercises.json', import.meta.url);
const counts = new URL('../src/library/revisions.json', import.meta.url);
const { rows, revisions } = withRevisions(JSON.parse(readFileSync(counts, 'utf8')) as Revisions, exercises);
writeFileSync(target, `[\n${rows.map((row) => `  ${JSON.stringify(row)}`).join(',\n')}\n]\n`);
writeFileSync(counts, `{\n${Object.entries(revisions).map(([id, one]) => `  ${JSON.stringify(id)}: ${JSON.stringify(one)}`).join(',\n')}\n}\n`);
console.log(`Wrote ${exercises.length} exercises`);
