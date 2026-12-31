// The versions of an export, so that every file the owner ever kept can still be restored.
//
// When a list is added to MIGRATIONS in schema.ts and the tables or columns change with it:
// 1. Raise VERSION, and write in COLUMNS what the database has now.
// 2. Add a step at the end of STEPS, which brings a file of the version before up to this one.
// 3. Keep a small made-up export of the new version as fixtures/backup-v<VERSION>.json, and leave the older ones as they are.
// The tests say so when one of these is forgotten.

/** Written in every export. */
export const VERSION = 1;

/** What an export of `VERSION` has: every table, and its columns by name. */
export const COLUMNS: Record<string, string[]> = {
  gyms: ['deleted', 'id', 'lat', 'lon', 'name', 'updated_at'],
  exercises: [
    'bar_unit', 'bar_weight', 'common', 'custom', 'deleted', 'everywhere', 'id', 'image', 'kind',
    'measure', 'name', 'note', 'plates', 'primary_muscles', 'rep_max', 'rep_min', 'rest_seconds',
    'secondary_muscles', 'step', 'step_unit', 'updated_at',
  ],
  machines: [
    'brand', 'deleted', 'empty_unit', 'empty_weight', 'exercise_id', 'id', 'link_group', 'merged_into',
    'model', 'name', 'note', 'plates', 'step', 'step_unit', 'unit', 'updated_at',
  ],
  machine_gyms: ['deleted', 'gym_id', 'id', 'machine_id', 'updated_at'],
  exercise_gyms: ['available', 'deleted', 'exercise_id', 'gym_id', 'id', 'updated_at'],
  workouts: ['date', 'deleted', 'ended_at', 'focus', 'gym_id', 'id', 'started_at', 'updated_at'],
  sets: [
    'deleted', 'exercise_id', 'id', 'logged_at', 'machine_id', 'position', 'reps', 'seconds', 'suggested_reps',
    'unit', 'updated_at', 'weight', 'workout_id',
  ],
  visits: ['arrived_at', 'deleted', 'gym_id', 'id', 'updated_at'],
  body_weights: ['date', 'deleted', 'id', 'measured_at', 'unit', 'updated_at', 'value'],
  settings: ['deleted', 'id', 'updated_at', 'value'],
};

/** The tables of a file as they were read, which are only checked after the last step. */
export type Tables = Record<string, unknown>;

/** The first one takes a file from version 1 to 2, the next one from 2 to 3. */
export const STEPS: ((tables: Tables) => Tables)[] = [];

/** Brings the tables of an older file up to date. */
export const upgrade = (tables: Tables, version: number, steps = STEPS): Tables =>
  steps.slice(version - 1).reduce((before, step) => step(before), tables);
