import type { Unit } from './types';

export const DEFAULT_PLATES: Record<Unit, number[]> = {
  lb: [45, 35, 25, 10, 5, 2.5],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
};

/**
 * What the lightest plate weighs on both sides together. Every weight on a bar is the bar and a number of these.
 * With a smaller step there must be smaller plates, so then it is the step.
 */
export const pairFor = (unit: Unit, step: number): number => Math.min(step, 2 * Math.min(...DEFAULT_PLATES[unit]));

const MAX_TARGET = 2000;                  // keeps a mistyped weight from taking forever

/**
 * The plates for each side that give the heaviest total not above the target, using the fewest
 * plates, largest first. There is no limit on how many of each plate can be used.
 * A target that is not a finite number gives the bar alone.
 */
export function platesPerSide(
  target: number,
  bar: number,
  plates: number[],
): { plates: number[]; total: number } {
  // One side is counted in whole quarters, so the sums stay exact.
  const wanted = Number.isFinite(target) ? Math.min(target, MAX_TARGET) : bar;
  const limit = Math.max(0, Math.floor((wanted - bar) * 2 + 1e-9));
  const sizes = [...plates].sort((a, b) => b - a);
  const count = [0];
  const last: number[] = [];
  let side = 0;
  for (let load = 1; load <= limit; load++) {
    count[load] = Infinity;
    for (const plate of sizes) {
      const rest = load - plate * 4;
      if (rest >= 0 && count[rest] + 1 < count[load]) {
        count[load] = count[rest] + 1;
        last[load] = plate;
      }
    }
    if (count[load] < Infinity) side = load;
  }

  const used: number[] = [];
  for (let load = side; load > 0; load -= last[load] * 4) used.push(last[load]);
  return { plates: used.sort((a, b) => b - a), total: bar + side / 2 };
}
