// Made-up workouts for try-update.sh, which must all still be there after an update.
// Usage: node scripts/updateData.ts fill|check <database>
import { DatabaseSync } from 'node:sqlite';

const WORKOUTS = 60;
const SETS = 8;
const EXERCISES = ['Barbell_Squat', 'Pushups', 'Dumbbell_Shrug'];
const DAY = 86_400_000;
const FIRST = Date.UTC(2025, 0, 6, 18);

type Row = Record<string, string | number | null>;

/** Only columns of the first version, since the database can be from any version. */
function madeUp(): Record<string, Row[]> {
  const shared = { updated_at: FIRST, deleted: 0, dirty: 1 };
  const workouts: Row[] = [];
  const sets: Row[] = [];
  for (let i = 0; i < WORKOUTS; i++) {
    const start = FIRST + i * 3 * DAY;
    workouts.push({
      id: `try-${i}`, ...shared, gym_id: 'try-gym', date: new Date(start).toISOString().slice(0, 10), started_at: start,
      ended_at: start + 3_600_000, focus: null,
    });
    for (let j = 0; j < SETS; j++) {
      sets.push({
        id: `try-${i}-${j}`, ...shared, workout_id: `try-${i}`, exercise_id: EXERCISES[(i + j) % EXERCISES.length], machine_id: null,
        position: j, weight: 42.5 + i, unit: j % 2 ? 'kg' : 'lb', reps: 5 + j, seconds: null, suggested_reps: null, logged_at: start + j * 60_000,
      });
    }
  }
  return {
    gyms: [{ id: 'try-gym', ...shared, name: 'Gym “A”', lat: null, lon: null }], workouts, sets,
    body_weights: [{ id: 'try-weight', ...shared, date: '2025-01-06', measured_at: FIRST, value: 70.5, unit: 'kg' }],
    settings: [{ id: 'weeklyGoal', ...shared, value: '5' }],
  };
}

/** Puts them in, and gives how many sets there are. */
export function fill(db: DatabaseSync): number {
  const tables = madeUp();
  db.exec('BEGIN');
  for (const [table, rows] of Object.entries(tables)) {
    const names = Object.keys(rows[0]);
    const insert = db.prepare(`INSERT OR REPLACE INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`);
    for (const row of rows) insert.run(...Object.values(row));
  }
  db.exec('COMMIT');
  return tables.sets.length;
}

/** What is no longer as it was put in, by its id. */
export function lost(db: DatabaseSync): string[] {
  return Object.entries(madeUp()).flatMap(([table, rows]) => {
    const now = new Map(db.prepare(`SELECT * FROM ${table}`).all().map((row) => [row.id, row]));
    // A backup may have taken them, which `dirty` says.
    return rows.filter(({ dirty, ...row }) => Object.entries(row).some(([name, value]) => now.get(row.id)?.[name] !== value))
      .map(({ id }) => `${table} ${id}`);
  });
}

if (import.meta.main) {
  const [what, file] = process.argv.slice(2);
  const db = new DatabaseSync(file);
  if (what === 'fill') {
    console.log(`Put in ${fill(db)} made-up sets`);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } else {
    const gone = lost(db);
    if (gone.length > 0) {
      console.error(`${gone.length} rows were lost or changed by the update, such as ${gone.slice(0, 3).join(', ')}`);
      process.exitCode = 1;
    } else console.log(`All ${WORKOUTS * SETS} made-up sets are still there`);
  }
  db.close();
}
