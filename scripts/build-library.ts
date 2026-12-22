// Turns the ids in src/library/picks.json into src/library/exercises.json.
// Usage: node scripts/build-library.ts <path to free-exercise-db's exercises.json>
import { readFileSync, writeFileSync } from 'node:fs';
import type { Kind, Measure, Muscle } from '../src/core/types';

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
  everywhere: boolean;
  common: number;                       // 1 is the most common
  image: string | null;
}

/** An id, an id with changes to the source entry, or a whole exercise that the source lacks. */
type Pick = string | ({ id: string } & Partial<Omit<Exercise, 'everywhere' | 'common'>>);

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

const MUSCLES: Record<Muscle, true> = {
  abdominals: true, abductors: true, adductors: true, biceps: true, calves: true, chest: true,
  forearms: true, glutes: true, hamstrings: true, lats: true, 'lower back': true, 'middle back': true,
  neck: true, quadriceps: true, shoulders: true, traps: true, triceps: true,
};

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function muscles(id: string, names: string[]): Muscle[] {
  return names.map((name) => (Object.hasOwn(MUSCLES, name) ? name as Muscle : fail(`${id}: unknown muscle "${name}"`)));
}

function fromSource(source: SourceExercise): Omit<Exercise, 'everywhere' | 'common'> {
  const { id, name, category, equipment } = source;
  if (category === 'stretching' || category === 'cardio') fail(`${id}: ${category} exercises are left out`);
  if (equipment === null || !Object.hasOwn(KINDS, equipment)) fail(`${id}: unknown equipment "${equipment}"`);
  return {
    id,
    name,
    kind: KINDS[equipment],
    measure: 'reps',
    primary_muscles: muscles(id, source.primaryMuscles),
    secondary_muscles: muscles(id, source.secondaryMuscles),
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
  if (primary_muscles.length === 0) fail(`${id}: no primary muscle`);
  return {
    id, name, kind, measure, primary_muscles, secondary_muscles,
    everywhere: kind !== 'machine' && kind !== 'cable',
    common: i + 1,
    image,
  };
});

const lines = exercises.map((exercise) => `  ${JSON.stringify(exercise)}`);
writeFileSync(new URL('../src/library/exercises.json', import.meta.url), `[\n${lines.join(',\n')}\n]\n`);
console.log(`Wrote ${exercises.length} exercises`);
