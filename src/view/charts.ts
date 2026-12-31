// Where the parts of the charts go, in points from the top left.
import { daysBetween } from '../core/dates';
import type { LocalDate } from '../core/types';

export interface Point { x: number; y: number }

export interface Measured { date: LocalDate; value: number }

/**
 * A line and loose dots on the same scale, spaced from left to right by date.
 * `height` is where the axis is, `right` the room kept for the last value. The height stands for at least the `least` part of
 * the largest number, so that a small change does not look large. `zero` is where 0 is, when there are values on both sides
 * of it.
 */
export function lineChart(
  points: Measured[], dots: Measured[], { width, height, right, least = 0 }: { width: number; height: number; right: number; least?: number },
): { line: Point[]; dots: Point[]; zero: number | null } {
  const TOP = 14, BOTTOM = 10, LEFT = 8;
  const all = [...points, ...dots];
  if (all.length === 0) return { line: [], dots: [], zero: null };
  const values = all.map(({ value }) => value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = Math.max(high - low, Math.max(Math.abs(high), Math.abs(low)) * least);
  const dates = all.map(({ date }) => date).sort();
  const days = daysBetween(dates[0], dates[dates.length - 1]);
  const yOf = (value: number) => TOP + (span === 0 ? 0.5 : 0.5 + ((high + low) / 2 - value) / span) * (height - TOP - BOTTOM);
  const place = (list: Measured[]) => list.map(({ date, value }) => ({
    x: LEFT + (days && (daysBetween(dates[0], date) / days) * (width - right - LEFT)),
    y: yOf(value),
  }));
  return { line: place(points), dots: place(dots), zero: low < 0 && high > 0 ? yOf(0) : null };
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

/** Above its place, and inside a chart of this width. */
export function bubbleAt({ x, y }: Point, size: { width: number; height: number }, width: number): Point {
  return { x: Math.max(0, Math.min(x - size.width / 2, width - size.width)), y: Math.max(-10, y - 14 - size.height) };
}

/** The middle of the last date: under its point, or next to the first date when that is long. */
export function lastDateAt(x: number, firstWidth: number, lastWidth: number, width: number): number {
  return Math.min(Math.max(x, firstWidth + 8 + lastWidth / 2), width - lastWidth / 2);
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

/** A letter of a name under a bar, as part of the text size. A little more than most, which also keeps names apart. */
const LETTER = 0.54;

/**
 * The names under the bars, or every second one and so on when they would run together. The others are empty. The `marked`
 * bar keeps its name.
 */
export function shownNames(names: string[], { column, size, marked = 0 }: { column: number; size: number; marked?: number }): string[] {
  for (let step = 1; ; step++) {
    const shown = names.map((name, i) => (i % step === marked % step ? name : ''));
    const places = shown.flatMap((name, i) => (name ? [{ i, half: name.length * LETTER * size / 2 }] : []));
    if (places.slice(1).every(({ i, half }, before) => half + places[before].half <= (i - places[before].i) * column)) return shown;
  }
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
