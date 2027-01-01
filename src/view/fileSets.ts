// What was done of an exercise in a file of another app, in short, so that the owner knows which one it was.
import type { LocalDate, Unit } from '../core/types';
import { WEIGHTS, isAssisted } from '../data/fitnotes';
import type { FitnotesData } from '../data/fitnotes';
import { formatNumber } from './numbers';
import { longDate } from './past';
import type { Reviewed } from './review';

/** A workout, or a body weight. */
export interface FileRow { key: string; day: string; what: string }

export interface FileSets {
  /** Such as "Heaviest: 120 lb, 8 reps", or null without a weight or a time. */
  best: string | null;
  /** Newest first. */
  rows: FileRow[];
  /** What opens all of them. */
  all: string;
  /** Such as "Seated press, last 100 lb for 10", to compare others with. */
  last: string;
}

interface Done {
  date: LocalDate;
  /** As the file has it, and in pounds to compare. Help counts as less than nothing. */
  weight: string | null; pounds: number;
  reps: number | null; seconds: number | null;
}

// A line breaks between two sets, never inside one.
const whole = (text: string): string => text.replaceAll(' ', '\u00a0');
const inWords = ({ reps, seconds }: Done): string => whole(seconds !== null ? `${seconds} s` : `${reps} ${reps === 1 ? 'rep' : 'reps'}`);
const inShort = ({ reps, seconds }: Done): string => whole(seconds !== null ? `${seconds} s` : String(reps));
const isSame = <T>(all: T[]): boolean => all.every((one) => one === all[0]);

function setsInShort(sets: Done[], { isHelp, hasUnit }: { isHelp: boolean; hasUnit: boolean }): string {
  const [{ weight }] = sets;
  const help = isHelp ? 'Help ' : '';
  if (isSame(sets.map((set) => set.weight))) {
    if (isSame(sets.map(inShort))) {
      const at = weight === null ? '' : isHelp ? ` with ${weight} of help` : ` at ${weight}`;
      return `${sets.length} ${sets.length === 1 ? 'set' : 'sets'} of ${inShort(sets[0])}${at}`;
    }
    if (weight === null) return `${sets.map(inShort).join(', ')}${sets[0].seconds === null ? ' reps' : ''}`;
    // Without a unit it would look like a time of day.
    if (hasUnit) return `${whole(help)}${weight}: ${sets.map(inShort).join(', ')}`;
  }
  return sets.map((set) => (set.weight === null ? inWords(set) : whole(`${help}${set.weight} × ${inShort(set)}`))).join(', ');
}

/** The heaviest, or the longest hold. */
const bestOf = (sets: Done[]): Done | undefined => [...sets].sort((a, b) => (b.seconds ?? 0) - (a.seconds ?? 0) || b.pounds - a.pounds || (b.reps ?? 0) - (a.reps ?? 0))[0];

function weightRows({ bodyWeights }: FitnotesData, today: LocalDate): FileRow[] {
  return [...bodyWeights]
    .sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1))
    .map(({ id, date, value, unit }) => ({ key: String(id), day: longDate(date, today), what: whole(`${formatNumber(value)} ${unit}`) }));
}

/** `unit` is what the owner chose for a file that does not say it. What cannot be imported is left out. */
export function fileSetsOf(data: FitnotesData, id: Reviewed['id'], unit: Unit | undefined, today: LocalDate): FileSets {
  if (id === WEIGHTS) {
    const rows = weightRows(data, today);
    return { best: null, rows, all: `See all ${rows.length.toLocaleString('en-US')} weights`, last: '' };
  }
  const name = data.exercises.find((exercise) => exercise.id === id)?.name ?? '';
  const isHelp = isAssisted(name);
  const hasUnit = !data.asksUnit || unit !== undefined;

  const days = new Map<LocalDate, Done[]>();
  for (const { exerciseId, date, weightLb, weightKg, reps, seconds } of data.sets) {
    if (exerciseId !== id || (reps === null && seconds === null)) continue;
    const own = data.asksUnit ? unit : weightKg === undefined ? 'lb' : 'kg';
    const done: Done = {
      date, weight: weightLb > 0 ? whole(`${formatNumber(weightKg ?? weightLb)}${own ? ` ${own}` : ''}`) : null,
      pounds: isHelp ? -weightLb : weightLb, reps, seconds,
    };
    const sameDay = days.get(date);
    if (sameDay) sameDay.push(done);
    else days.set(date, [done]);
  }
  const workouts = [...days].sort(([a], [b]) => (a < b ? 1 : -1));
  const rows = workouts.map(([date, sets]) => ({ key: date, day: longDate(date, today), what: setsInShort(sets, { isHelp, hasUnit }) }));

  // One of 0 reps failed.
  const good = workouts.flatMap(([, sets]) => sets).filter(({ reps, seconds }) => (reps ?? seconds ?? 0) > 0);
  const isWeighted = good.some(({ weight }) => weight !== null);
  const best = bestOf(good.filter(({ weight, seconds }) => weight !== null || seconds !== null || (isHelp && isWeighted)));
  const last = bestOf(good.filter(({ date }) => date === good[0].date));
  const bestText = best && (best.seconds !== null
    ? `Longest: ${[inWords(best), ...(best.weight === null ? [] : [best.weight])].join(', ')}`
    : `${isHelp ? 'Least help' : 'Heaviest'}: ${best.weight ?? 'no help'}, ${best.reps} ${best.reps === 1 ? 'rep' : 'reps'}`);
  const lastText = last && (last.weight === null ? inWords(last) : `${last.weight}${isHelp ? ' of help' : ''} for ${inShort(last)}`);
  return {
    best: bestText ?? null, rows, all: `See all ${rows.length.toLocaleString('en-US')} workouts`,
    last: lastText === undefined ? name : `${name}, last ${lastText}`,
  };
}
