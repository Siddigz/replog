// Gym plates as the app draws them: for days rested, for the weekly goal and on the bar.
import type { Group } from '../core/groups';
import type { Unit } from '../core/types';
import type { Colour } from '../ui/theme';

export const GROUP_COLOURS: Record<Group, Colour> = {
  Legs: 'red', Shoulders: 'darkGold', Arms: 'green', Back: 'purple', Chest: 'blue',
};

const LARGEST_DISC = 62;
const DISC_SIZES = [32, 37, 42, 46, 50, 54, 56, 58, 60, LARGEST_DISC];

/** The width of the plate for a number of days rested. Null means never trained. */
export function discSize(days: number | null): number {
  return DISC_SIZES[days ?? DISC_SIZES.length] ?? LARGEST_DISC;
}

export interface LoadedPlate { colour: Colour; height: number; width: number }

// Heaviest first, in about the colours that plates have in a gym.
const LOOKS: Record<Unit, [weight: number, LoadedPlate][]> = {
  lb: [
    [45, { colour: 'blue', height: 112, width: 28 }],
    [35, { colour: 'gold', height: 98, width: 26 }],
    [25, { colour: 'green', height: 84, width: 24 }],
    [10, { colour: 'purple', height: 66, width: 20 }],
    [5, { colour: 'red', height: 54, width: 17 }],
    [2.5, { colour: 'steel', height: 44, width: 14 }],
  ],
  kg: [
    [25, { colour: 'red', height: 112, width: 28 }],
    [20, { colour: 'blue', height: 106, width: 28 }],
    [15, { colour: 'gold', height: 95, width: 26 }],
    [10, { colour: 'green', height: 84, width: 24 }],
    [5, { colour: 'purple', height: 66, width: 20 }],
    [2.5, { colour: 'steel', height: 54, width: 17 }],
    [1.25, { colour: 'steel', height: 44, width: 14 }],
  ],
};

/** An unusual plate looks like the next lighter usual one. */
export function loadedPlates(plates: number[], unit: Unit): LoadedPlate[] {
  const looks = LOOKS[unit];
  return plates.map((plate) => (looks.find(([weight]) => weight <= plate) ?? looks[looks.length - 1])[1]);
}

export function eachSide(plates: number[]): string {
  return plates.join(' + ') || 'No plates';
}

/** One place for each day done, then an empty one (null) for each day left of the goal. */
export function weekPlates(done: string[], goal: number): (string | null)[] {
  const names = Math.max(done.length, goal) > 5 ? done.map((day) => day.slice(0, 2)) : done;
  return [...names, ...Array<null>(Math.max(0, goal - done.length)).fill(null)];
}
