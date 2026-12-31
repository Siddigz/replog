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
const RUN = `Run “${SCRIPT}” on your Mac again`;

const PROBLEMS: Record<Reason, string> = {
  offline: 'No answer. It tries again by itself.',
  key: 'The key of your online copy was changed.',
  'old app': 'Another phone has a newer version of RepLog. Update this one, and it goes on.',
  'old store': `Your online copy is too old for this version of RepLog. ${RUN}, and it goes on.`,
  server: 'Your online copy has a problem. It tries again by itself.',
};

/** Why the last backup did not work, when that is all there is to say. A fault that lasts does not pass by itself. */
const problemOf = ({ problem, warn }: BackupState): string | null =>
  problem && (problem === 'server' && warn ? `Your online copy has had a problem for a week. ${RUN}.` : PROBLEMS[problem]);

/** The parts of the screen while it is on. What was wrong is not said while it tries again. */
export function showBackup(state: BackupState, now: number, timeZone: string): { last: string; waiting: string | null; problem: string | null } {
  const { lastBackup, waiting, isRunning } = state;
  return {
    last: isRunning ? 'Backing up' : lastBackupText(lastBackup, now, timeZone),
    waiting: waiting === 0 ? null : `${count(waiting, 'change')} ${waiting === 1 ? 'waits' : 'wait'}, saved on this phone`,
    problem: isRunning ? null : problemOf(state),
  };
}

/** The row in Settings. */
export function backupRow({ isOn, wasOn, lastBackup, problem, warn }: BackupState, now: number, timeZone: string): { value?: string; detail?: string } {
  if (!isOn) return { value: wasOn ? 'Off' : 'Not set up yet' };
  const last = lastBackupText(lastBackup, now, timeZone);
  // The others need the owner.
  const passes = problem === null || problem === 'offline' || (problem === 'server' && !warn);
  return { detail: passes ? last : `${last}. It stopped, see why.` };
}

const MISSING: Record<Missing, string> = {
  offline: 'No answer from this address. Look at the address, and whether this phone is online.',
  'no store': `There is no online copy at this address. Look at the address, or run “${SCRIPT}” on your Mac first.`,
  'no key': `Your online copy has no fingerprint yet. ${RUN} and paste it.`,
  key: `Your online copy has the fingerprint of another key. ${RUN} and paste the one of this phone.`,
  'used key': 'The key of this phone went to another address before. Type that address again, or press “Make a new key”.',
  server: `Your online copy has no tables yet. ${RUN}, which makes them.`,
};
const MISSING_WITH_OWN: Partial<Record<Missing, string>> = {
  key: 'Your online copy has another key than this one.',
  'used key': 'This key went to another address before, so it is not sent to this one. Type that address again, or make a new key on your other phone.',
};
/** What to do next. With a key of their own they need no fingerprint. */
export const missingText = (missing: Missing, isOwnKey: boolean): string => (isOwnKey ? MISSING_WITH_OWN[missing] : undefined) ?? MISSING[missing];

const MISSING_FOR_NEW_KEY: Partial<Record<Missing, string>> = {
  offline: 'No answer from your online copy. Look whether this phone is online, and try again.',
  'no store': 'Your online copy does not answer as it should. Try again later.',
  'used key': 'This key was used for something else before, so it is not used here. Make a new one on your other phone.',
};
/** For where only the key is entered. */
export const newKeyText = (missing: Missing): string => MISSING_FOR_NEW_KEY[missing] ?? missingText(missing, true);

const NOT_BROUGHT: Partial<Record<Reason, string>> = {
  offline: 'No answer from your online copy.', server: 'Your online copy has a problem.',
};
export const notBroughtText = (reason: Reason): string => (reason === 'key'
  ? 'Not possible now: the key of your online copy was changed. Close this to see what to do.'
  : `${NOT_BROUGHT[reason] ?? PROBLEMS[reason]} Nothing was changed.`);

export const broughtText = (rows: number): string => (rows === 0 ? 'Nothing was missing' : `Brought back ${count(rows, 'thing')}`);

/** The day of a weekly copy, and how long ago that is. */
export function copyText(takenAt: number, now: number, timeZone: string): { day: string; ago: string } {
  const [day, today] = [takenAt, now].map((at) => toLocal(at, timeZone).date);
  return { day: dateText(day, today), ago: agoText(Math.max(0, daysBetween(day, today)), '') };
}
