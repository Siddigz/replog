// Where the parts of the charts go, in points from the top left.
import type { LocalDate } from '../core/types';

export interface Point { x: number; y: number }

/**
 * A line, evenly spaced from left to right, and loose dots on the same scale.
 * `height` is where the axis is, `right` the room kept for the last value.
 */
export function lineChart(
  values: number[], dots: number[], { width, height, right }: { width: number; height: number; right: number },
): { line: Point[]; dots: Point[] } {
  const TOP = 14, BOTTOM = 10, LEFT = 8;
  const low = Math.min(...values, ...dots);
  const high = Math.max(...values, ...dots);
  const y = (value: number) => TOP + (high === low ? 0.5 : (high - value) / (high - low)) * (height - TOP - BOTTOM);
  const place = (list: number[]) => list.map((value, i) => ({
    x: LEFT + (list.length > 1 ? (i * (width - right - LEFT)) / (list.length - 1) : 0),
    y: y(value),
  }));
  return { line: place(values), dots: place(dots) };
}

export interface Bar extends Point { width: number; height: number }

/** `height` is where the axis is, `top` the room kept above the highest bar for its value. */
export function barChart(
  values: number[], goal: number | undefined, { width, height, top }: { width: number; height: number; top: number },
): { bars: Bar[]; goalY: number } {
  const most = Math.max(...values, goal ?? 0) || 1;
  const tall = (value: number) => (value / most) * (height - top);
  const column = width / values.length;
  const bar = Math.min(24, column - 4);
  return {
    bars: values.map((value, i) => ({
      x: column * i + (column - bar) / 2, y: height - tall(value), width: bar, height: tall(value),
    })),
    goalY: height - tall(goal ?? 0),
  };
}

/** Which position is closest to a tap. */
export function nearest(positions: number[], x: number): number | null {
  if (positions.length === 0) return null;
  const away = positions.map((position) => Math.abs(position - x));
  return away.indexOf(Math.min(...away));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The month under the first of its weeks, and nothing under the others. */
export function monthLabels(weeks: LocalDate[]): string[] {
  const month = (i: number) => weeks[i]?.slice(0, 7);
  return weeks.map((date, i) => {
    const first = month(i) !== month(i - 1);
    // With a single week left of the first month, its name would touch the next one.
    const crowded = i === 0 && weeks.length > 1 && month(1) !== month(0);
    return first && !crowded ? MONTHS[Number(date.slice(5, 7)) - 1] : '';
  });
}
