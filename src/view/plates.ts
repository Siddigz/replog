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

const NAME = 69;
const BETWEEN = 4;

/**
 * How much smaller the five plates have to be so that they do not touch: the widest name and four of the largest plates
 * share the width of the screen, without its edges.
 */
export function discRoom(width: number, textSize: number): number {
  return Math.min(1, (width - 32 - 4 * BETWEEN - NAME * Math.min(textSize, 1.3)) / 4 / LARGEST_DISC);
}

interface Look { colour: Colour; ink: string; height: number; width: number }

/** One plate, or one drawn for `times` of the same. */
export interface LoadedPlate extends Look { weight: number; times: number }

// The colours that are too light for a white number get a dark one.
const WHITE = '#FBF0EE';
const DARK = '#0D1013';

// Heaviest first, in about the colours that plates have in a gym.
const LOOKS: Record<Unit, [weight: number, Look][]> = {
  lb: [
    [45, { colour: 'blue', ink: WHITE, height: 112, width: 40 }],
    [35, { colour: 'gold', ink: DARK, height: 98, width: 38 }],
    [25, { colour: 'green', ink: DARK, height: 84, width: 36 }],
    [10, { colour: 'purple', ink: WHITE, height: 66, width: 34 }],
    [5, { colour: 'red', ink: WHITE, height: 54, width: 32 }],
    [2.5, { colour: 'steel', ink: DARK, height: 48, width: 32 }],
  ],
  kg: [
    [25, { colour: 'red', ink: WHITE, height: 112, width: 40 }],
    [20, { colour: 'blue', ink: WHITE, height: 106, width: 40 }],
    [15, { colour: 'gold', ink: DARK, height: 95, width: 38 }],
    [10, { colour: 'green', ink: DARK, height: 84, width: 36 }],
    [5, { colour: 'purple', ink: WHITE, height: 66, width: 34 }],
    [2.5, { colour: 'steel', ink: DARK, height: 54, width: 32 }],
    [1.25, { colour: 'steel', ink: DARK, height: 48, width: 32 }],
  ],
};

// With more of the same drawn one by one, the numbers would be too small to read from a distance.
const MOST_ALIKE = 2;

/** Heaviest first, as they come. An unusual plate looks like the next lighter usual one. */
export function loadedPlates(plates: number[], unit: Unit): LoadedPlate[] {
  const looks = LOOKS[unit];
  const lookOf = (plate: number) => (looks.find(([weight]) => weight <= plate) ?? looks[looks.length - 1])[1];
  return plates.flatMap((weight, i) => {
    const times = plates.filter((plate) => plate === weight).length;
    if (times <= MOST_ALIKE) return { ...lookOf(weight), weight, times: 1 };
    return plates.indexOf(weight) === i ? { ...lookOf(weight), weight, times } : [];
  });
}

export function eachSide(plates: number[]): string {
  return plates.join(' + ') || 'No plates';
}

/** One place for each day done, then an empty one (null) for each day left of the goal. */
export function weekPlates(done: string[], goal: number): (string | null)[] {
  const names = Math.max(done.length, goal) > 5 ? done.map((day) => day.slice(0, 2)) : done;
  return [...names, ...Array<null>(Math.max(0, goal - done.length)).fill(null)];
}
