// Where the parts of the charts go, in points from the top left.
import { daysBetween } from '../core/dates';
import type { LocalDate } from '../core/types';

export interface Point { x: number; y: number }

export interface Measured { date: LocalDate; value: number }

/**
 * A line and loose dots on the same scale, spaced from left to right by date.
 * `height` is where the axis is, `right` the room kept for the last value.
 */
export function lineChart(
  points: Measured[], dots: Measured[], { width, height, right }: { width: number; height: number; right: number },
): { line: Point[]; dots: Point[] } {
  const TOP = 14, BOTTOM = 10, LEFT = 8;
  const all = [...points, ...dots];
  if (all.length === 0) return { line: [], dots: [] };
  const values = all.map(({ value }) => value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const dates = all.map(({ date }) => date).sort();
  const days = daysBetween(dates[0], dates[dates.length - 1]);
  const place = (list: Measured[]) => list.map(({ date, value }) => ({
    x: LEFT + (days && (daysBetween(dates[0], date) / days) * (width - right - LEFT)),
    y: TOP + (high === low ? 0.5 : (high - value) / (high - low)) * (height - TOP - BOTTOM),
  }));
  return { line: place(points), dots: place(dots) };
}

/** Where the first value fits without the line through it: above its point, under it or beside it. Null for nowhere. */
export function firstLabel(line: Point[], { width, height }: { width: number; height: number }, axis: number): Point | null {
  const { x, y } = line[0];
  const lineIsClear = (left: number, top: number) => line.slice(1).every((b, i) => {
    const a = line[i];
    for (let at = Math.max(left, a.x); at <= Math.min(left + width, b.x); at++) {
      const lineY = b.x === a.x ? b.y : a.y + ((b.y - a.y) * (at - a.x)) / (b.x - a.x);
      if (lineY > top && lineY < top + height) return false;
    }
    return true;
  });
  const places = [
    { x: x - 4, y: y - 8 - height }, { x: x - 4, y: y + 6 },
    { x: x + 14, y: y - height / 2 },
    { x: x - 4, y: y - 18 - height }, { x: x - 4, y: y + 16 },
  ];
  return places.find((place) => place.y >= 0 && place.y + height <= axis && lineIsClear(place.x, place.y)) ?? null;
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

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
