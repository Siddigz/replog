// How exercises, machines, muscles and days read on screen.
import type { Focus } from '../core/groups';
import type { Kind, LocalDate, Muscle } from '../core/types';
import type { MachineName } from '../data/store';
import { MONTHS } from './charts';

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const KINDS: { key: Kind; text: string }[] = [
  { key: 'barbell', text: 'Barbell' }, { key: 'dumbbell', text: 'Dumbbell' }, { key: 'machine', text: 'Machine' },
  { key: 'cable', text: 'Cable' }, { key: 'bodyweight', text: 'Body weight' }, { key: 'other', text: 'Other' },
];
export const kindText = (kind: Kind): string => KINDS.find(({ key }) => key === kind)!.text;

/** "a, b and c" */
export function listText(words: readonly string[], last: 'and' | 'or' = 'and'): string {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`;
}

/** Such as "Chest, also shoulders and triceps". */
export function musclesText({ primary, secondary }: { primary: Muscle[]; secondary: Muscle[] }): string {
  const others = secondary.filter((muscle) => !primary.includes(muscle));
  const main = capital(listText(primary));
  return main && others.length > 0 ? `${main}, also ${listText(others)}` : main;
}

/** What a day for some muscles is called. */
export const DAYS: Record<Focus, string> = {
  push: 'Push day', pull: 'Pull day', legs: 'Leg day', upper: 'Upper body day', arms: 'Arm day', core: 'Core day', full: 'Full body day',
};

/** Such as "4 days ago". `never` is what to say for null. */
export function agoText(days: number | null, never: string): string {
  if (days === null) return never;
  if (days < 2) return days === 1 ? 'Yesterday' : 'Today';
  return `${days} days ago`;
}

/** Such as "Nov 6", with the year when it is not this one. */
export function dateText(date: LocalDate, today: LocalDate): string {
  const [year, month, day] = date.split('-').map(Number);
  const text = `${MONTHS[month - 1]} ${day}`;
  return date.slice(0, 4) === today.slice(0, 4) ? text : `${text}, ${year}`;
}

/** The name on a machine as the title, and under it the exercise. Without a name, the exercise is the title. */
export interface Title { title: string; type: string | null }

// Emoji are held together by two of these, which stay after one.
const INVISIBLE = /(?<![\p{So}\p{Sk}\ufe0f])[\u200d\ufe0f]|(?![\u200d\s])\p{Cf}|(?!\s)\p{Cc}|[\ufeff\u034f\u115f\u1160\u3164\uffa0]/gu;

/** A name as it is saved: without what cannot be seen, and with single spaces. */
export const cleanName = (name: string): string => name.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();

/** Names that are equal like this are the same to the owner. */
export const plain = (name: string): string => cleanName(name).toLowerCase();

/** Such as "Red press in your file", for an imported machine that had another name there. */
export const inFileText = (machine: MachineName | undefined): string[] => (machine?.inFile ? [`${machine.inFile} in your file`] : []);

/** Gives the title for an exercise on a machine. Where two machines have one name, `type` has their gyms and names in the file too. */
export function machineNamer(names: Map<string, MachineName>): (exercise: string, machineId: string | null) => Title {
  const machines = new Map([...names.values()].filter(({ deleted }) => !deleted).map((machine) => [machine.id, machine]));
  const counts = new Map<string, number>();
  for (const { name } of machines.values()) {
    if (name !== null) counts.set(plain(name), (counts.get(plain(name)) ?? 0) + 1);
  }
  return (exercise, machineId) => {
    const machine = machineId === null ? undefined : names.get(machineId);
    if (!machine || machine.name === null) return { title: exercise, type: null };
    const { name, gyms } = machine;
    const isTwin = (counts.get(plain(name)) ?? 0) > 1;
    const parts = [
      ...(plain(name) === plain(exercise) ? [] : [exercise]),
      ...(isTwin && gyms.length > 0 ? [`at ${listText(gyms)}`] : []),
      ...(isTwin ? inFileText(machine) : []),
    ];
    return { title: name, type: capital(parts.join(', ')) || null };
  };
}
