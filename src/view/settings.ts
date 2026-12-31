// What the owner can set, each kept as JSON under its own name.
import { DEFAULT_REMINDERS } from '../core/reminders';
import type { Unit } from '../core/types';
import type { Store } from '../data/store';

export interface Settings {
  unit: Unit;
  /** For body weight, or null to follow `unit`. */
  bodyUnit: Unit | null;
  restSeconds: number;
  weeklyGoal: number;
  /** How many days without a workout before a reminder. */
  daysOff: number;
  remind: boolean;
  /** Minutes after midnight, or null to learn the time from the workouts. */
  fixedMinute: number | null;
  /** The gym used last. */
  gymId: string | null;
  /** Whether the owner chose that gym, and not a location. */
  gymByHand: boolean;
}

const within = (low: number, high: number) => (value: unknown): boolean =>
  Number.isInteger(value) && (value as number) >= low && (value as number) <= high;

const SETTINGS: { [K in keyof Settings]: { usual: Settings[K]; allows(value: unknown): boolean } } = {
  unit: { usual: 'lb', allows: (value) => value === 'lb' || value === 'kg' },
  bodyUnit: { usual: null, allows: (value) => value === null || value === 'lb' || value === 'kg' },
  restSeconds: { usual: 90, allows: within(0, 3600) },
  weeklyGoal: { usual: DEFAULT_REMINDERS.weeklyGoal, allows: within(1, 7) },
  daysOff: { usual: DEFAULT_REMINDERS.daysOff, allows: within(1, 365) },
  remind: { usual: true, allows: (value) => typeof value === 'boolean' },
  fixedMinute: { usual: DEFAULT_REMINDERS.fixedMinute, allows: (value) => value === null || within(0, 1439)(value) },
  gymId: { usual: null, allows: (value) => value === null || typeof value === 'string' },
  gymByHand: { usual: false, allows: (value) => typeof value === 'boolean' },
};

export function settings(store: Store) {
  return {
    async get<K extends keyof Settings>(key: K): Promise<Settings[K]> {
      const { usual, allows } = SETTINGS[key];
      const row = await store.get<{ value: string | null }>('settings', key);
      if (!row || row.value === null) return usual;
      const value: unknown = JSON.parse(row.value);
      return allows(value) ? value as Settings[K] : usual;
    },
    async set<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
      if (!SETTINGS[key].allows(value)) throw new Error(`Bad value for ${key}: ${value}`);
      await store.put('settings', { id: key, value: JSON.stringify(value) });
    },
  };
}

/** What was changed on a screen and is not what is saved yet. The same object when nothing was saved meanwhile. */
export function notYetSaved<T extends object>(changed: Partial<T>, saved: T): Partial<T> {
  const left = Object.entries(changed).filter(([key, value]) => saved[key as keyof T] !== value);
  return left.length === Object.keys(changed).length ? changed : Object.fromEntries(left) as Partial<T>;
}
