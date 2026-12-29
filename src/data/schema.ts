import type { Db } from './db';

const SHARED = `id TEXT PRIMARY KEY, updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 1`;

const VERSION_1_TABLES: Record<string, string> = {
  gyms: 'name TEXT NOT NULL, lat REAL, lon REAL',
  exercises: `name TEXT NOT NULL, kind TEXT NOT NULL, measure TEXT NOT NULL DEFAULT 'reps',
    primary_muscles TEXT NOT NULL DEFAULT '[]', secondary_muscles TEXT NOT NULL DEFAULT '[]',
    everywhere INTEGER NOT NULL DEFAULT 0, common INTEGER NOT NULL DEFAULT 1000,
    rep_min INTEGER NOT NULL DEFAULT 8, rep_max INTEGER NOT NULL DEFAULT 12,
    step REAL, step_unit TEXT, plates INTEGER NOT NULL DEFAULT 0, bar_weight REAL, bar_unit TEXT,
    rest_seconds INTEGER NOT NULL DEFAULT 90, note TEXT, image TEXT, custom INTEGER NOT NULL DEFAULT 0`,
  machines: `exercise_id TEXT NOT NULL, name TEXT, brand TEXT, model TEXT, unit TEXT, step REAL,
    step_unit TEXT, plates INTEGER, empty_weight REAL, empty_unit TEXT, note TEXT, link_group TEXT, merged_into TEXT`,
  machine_gyms: 'machine_id TEXT NOT NULL, gym_id TEXT NOT NULL',
  exercise_gyms: 'exercise_id TEXT NOT NULL, gym_id TEXT NOT NULL, available INTEGER NOT NULL',
  workouts: 'gym_id TEXT, date TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER, focus TEXT',
  sets: `workout_id TEXT NOT NULL, exercise_id TEXT NOT NULL, machine_id TEXT,
    position INTEGER NOT NULL, weight REAL, unit TEXT, reps INTEGER, seconds INTEGER,
    suggested_reps INTEGER, logged_at INTEGER`,
  visits: 'gym_id TEXT NOT NULL, arrived_at INTEGER NOT NULL',
  body_weights: 'date TEXT NOT NULL, measured_at INTEGER, value REAL NOT NULL, unit TEXT NOT NULL',
  settings: 'value TEXT',
};

export const TABLES: readonly string[] = Object.keys(VERSION_1_TABLES);

// One list of statements for each version. A later change adds a list; it does not edit these.
// A backup must have exactly the tables and columns of the schema. So a change here also needs a new
// backup version in transfer.ts and a way to upgrade older backup files, or they would be refused.
const MIGRATIONS: string[][] = [
  [
    // What this device knows about its own backup, and what its last workout added to a gym (`added`).
    // Never exported or sent, so not one of TABLES.
    'CREATE TABLE local (key TEXT PRIMARY KEY, value TEXT)',
    ...Object.entries(VERSION_1_TABLES).map(([table, columns]) => `CREATE TABLE ${table} (${SHARED}, ${columns})`),
    'CREATE INDEX sets_by_exercise ON sets (exercise_id, machine_id)',
    'CREATE INDEX sets_by_workout ON sets (workout_id)',
    'CREATE INDEX workouts_open ON workouts (started_at) WHERE ended_at IS NULL AND deleted = 0',
  ],
];

/** The latest version, which this app works with. */
export const SCHEMA = MIGRATIONS.length;

/** Brings the database up to the latest version. */
export async function migrate(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    const [{ user_version: version }] = await tx.all<{ user_version: number }>('PRAGMA user_version');
    if (version > MIGRATIONS.length) {
      throw new Error(`The database is version ${version}, newer than this app knows`);
    }
    if (version === MIGRATIONS.length) return;
    for (const statement of MIGRATIONS.slice(version).flat()) await tx.run(statement);
    await tx.run(`PRAGMA user_version = ${MIGRATIONS.length}`);
  });
}
