// How the online backup reads on screen.
import { daysBetween, toLocal } from '../core/dates';
import type { Reason } from '../data/sync';
import type { BackupState, Missing } from './backup';
import { agoText, dateText } from './names';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Such as "Last backup: 5 min ago". */
export function lastBackupText(at: number | null, now: number, timeZone: string): string {
  if (at === null) return 'No backup yet';
  const ago = now - at;
  const day = (time: number) => toLocal(time, timeZone).date;
  const text = ago < MINUTE ? 'just now'
    : ago < HOUR ? `${Math.floor(ago / MINUTE)} min ago`
      : ago < 24 * HOUR ? `${Math.floor(ago / HOUR)} h ago`
        : agoText(daysBetween(day(at), day(now)), '').toLowerCase();
  return `Last backup: ${text}`;
}

const count = (number: number, one: string): string => `${number.toLocaleString('en-US')} ${one}${number === 1 ? '' : 's'}`;

export const SCRIPT = 'npm run backup';

const PROBLEMS: Record<Reason, string> = {
  offline: 'No answer. It tries again by itself.',
  key: `The store does not take the key of this phone. Run “${SCRIPT}” on your Mac again and paste this fingerprint.`,
  'old app': 'Another device has a newer version of RepLog. Update this one, and it goes on.',
  'old store': `This version of RepLog needs a newer store. Run “${SCRIPT}” on your Mac again, and it goes on.`,
  server: 'The store has a problem. It tries again by itself.',
};

/** The parts of the screen while it is on. */
export function showBackup(state: BackupState, now: number, timeZone: string): { last: string; waiting: string | null; problem: string | null } {
  const { lastBackup, waiting, problem, isRunning } = state;
  return {
    last: isRunning ? 'Backing up' : lastBackupText(lastBackup, now, timeZone),
    waiting: waiting === 0 ? null : `${count(waiting, 'change')} ${waiting === 1 ? 'waits' : 'wait'}, saved on this phone`,
    problem: problem && PROBLEMS[problem],
  };
}

/** The row in Settings. */
export function backupRow({ isOn, wasOn, lastBackup, problem }: BackupState, now: number, timeZone: string): { value?: string; detail?: string } {
  if (!isOn) return { value: wasOn ? 'Off' : 'Not set up yet' };
  const last = lastBackupText(lastBackup, now, timeZone);
  // These need the owner. The others pass.
  return { detail: problem === null || problem === 'offline' || problem === 'server' ? last : `${last}. It stopped, see why.` };
}

const MISSING: Record<Missing, string> = {
  'used key': 'This key went to another address before, so it is not used here. Make a new one, or enter the first address again.',
  offline: 'No answer from this address. Look at the address, and whether this phone is online.',
  'no store': `There is no RepLog store at this address. Look at the address, or run “${SCRIPT}” first.`,
  'no key': `The store is online but has no key yet. Run “${SCRIPT}” again and paste the fingerprint.`,
  key: `The store has another key. Run “${SCRIPT}” again and paste the fingerprint of this phone.`,
  server: `The store is online but does not work yet. Run “${SCRIPT}” again, which makes its tables.`,
};
/** What to do next. With a key of their own they need no fingerprint. */
export const missingText = (missing: Missing, isOwnKey: boolean): string =>
  (missing === 'key' && isOwnKey ? 'The store has another key than this one.' : MISSING[missing]);

const NOT_BROUGHT: Partial<Record<Reason, string>> = { offline: 'No answer from the store.', server: 'The store has a problem.' };
export const notBroughtText = (reason: Reason): string => `${NOT_BROUGHT[reason] ?? PROBLEMS[reason]} Nothing was changed.`;

export const broughtText = (rows: number): string => (rows === 0 ? 'Nothing was missing' : `Brought back ${count(rows, 'thing')}`);

/** The day of a weekly copy, and how long ago that is. */
export function copyText(takenAt: number, now: number, timeZone: string): { day: string; ago: string } {
  const [day, today] = [takenAt, now].map((at) => toLocal(at, timeZone).date);
  return { day: dateText(day, today), ago: agoText(Math.max(0, daysBetween(day, today)), '') };
}
