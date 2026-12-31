import { describe, expect, it } from 'vitest';
import { barChart, bubbleAt, firstLabel, lastDateAt, lineChart, monthLabels, nearest, shownNames } from './charts';

describe('lineChart', () => {
  const size = { width: 320, height: 100, right: 60 };
  /** One value a day. */
  const daily = (...values: number[]) => values.map((value, i) => ({ date: `2026-10-0${i + 1}`, value }));

  it('goes from the left edge to the room kept for the last value', () => {
    const { line } = lineChart(daily(165, 170, 185), [], size);
    expect(line.map((point) => point.x)).toEqual([8, 134, 260]);
  });

  it('spaces by date, so a long break is wide', () => {
    const { line } = lineChart([
      { date: '2026-10-01', value: 1 }, { date: '2026-10-03', value: 2 }, { date: '2026-12-10', value: 3 },
    ], [], size);
    expect(line.map((point) => point.x)).toEqual([8, 8 + (252 * 2) / 70, 260]);
  });

  it('puts dots at their own dates, also with more dots than points', () => {
    const { line, dots } = lineChart([{ date: '2026-10-05', value: 1 }], daily(1, 2, 3, 4, 5), size);
    expect(dots.map((point) => point.x)).toEqual([8, 71, 134, 197, 260]);
    expect(line[0].x).toBe(260);
  });

  it('puts the highest value at the top and the lowest above the axis', () => {
    const { line } = lineChart(daily(165, 175, 185), [], size);
    expect(line.map((point) => point.y)).toEqual([90, 52, 14]);
  });

  it('gives the dots and the line one scale', () => {
    const { line, dots } = lineChart(daily(10, 20), daily(0, 40), size);
    expect(dots.map((point) => point.y)).toEqual([90, 14]);
    expect(line.map((point) => point.y)).toEqual([71, 52]);
  });

  it('draws equal values as a level line in the middle', () => {
    expect(lineChart(daily(80, 80), [], size).line.map((point) => point.y)).toEqual([52, 52]);
  });

  it('keeps a change under the least height small, in the middle', () => {
    // 15 % of 200 is 30, so 6 is a fifth of the height.
    const small = lineChart(daily(194, 200), [], { ...size, least: 0.15 }).line.map((point) => point.y);
    expect(small[0]).toBeCloseTo(59.6);
    expect(small[1]).toBeCloseTo(44.4);
    // Dots count, and a larger change fills the height as before.
    expect(lineChart(daily(100, 100), daily(80, 100), { ...size, least: 0.15 }).dots.map((point) => point.y)).toEqual([90, 14]);
    expect(lineChart(daily(0, 0), [], { ...size, least: 0.15 }).line.map((point) => point.y)).toEqual([52, 52]);
  });

  it('takes the least height from the largest number, also below 0', () => {
    const small = lineChart(daily(-200, -194), [], { ...size, least: 0.15 }).line.map((point) => point.y);
    expect(small[0]).toBeCloseTo(59.6);
    expect(small[1]).toBeCloseTo(44.4);
  });

  it('says where 0 is when the values are on both sides of it', () => {
    expect(lineChart(daily(-30, 0, 10), [], size).zero).toBe(33);
    for (const values of [[-30, 0], [0, 10], [5, 10], [0, 0], []]) expect(lineChart(daily(...values), [], size).zero, String(values)).toBeNull();
  });

  it('copes with one value, one day and none', () => {
    expect(lineChart(daily(80), [], size).line).toEqual([{ x: 8, y: 52 }]);
    const day = [{ date: '2026-10-01', value: 80 }, { date: '2026-10-01', value: 80 }];
    expect(lineChart(day, [], size).line.map((point) => point.x)).toEqual([8, 8]);
    expect(lineChart([], [], size).line).toEqual([]);
  });
});

describe('firstLabel', () => {
  const label = { width: 26, height: 18 };
  const from = (x: number, y: number, ...rest: [number, number][]) => [{ x, y }, ...rest.map(([a, b]) => ({ x: a, y: b }))];

  it('is above the first point when the line is level or rises slowly', () => {
    expect(firstLabel(from(8, 89, [48, 89]), label, 99)).toEqual({ x: 4, y: 63 });
    expect(firstLabel(from(8, 89, [108, 70]), label, 99)).toEqual({ x: 4, y: 63 });
  });

  it('is under a point at the top', () => {
    expect(firstLabel(from(8, 14, [150, 30]), label, 99)).toEqual({ x: 4, y: 20 });
    expect(firstLabel(from(8, 14, [150, 80]), label, 99)).toEqual({ x: 4, y: 30 });
  });

  it('is beside the point when the line rises or falls steeply', () => {
    expect(firstLabel(from(8, 89, [28, 40]), label, 99)).toEqual({ x: 22, y: 80 });
    expect(firstLabel(from(8, 14, [28, 80]), label, 99)).toEqual({ x: 22, y: 5 });
  });

  it('moves further away from a line that rises a little faster', () => {
    expect(firstLabel(from(8, 89, [150, 23]), label, 99)).toEqual({ x: 4, y: 53 });
  });

  it('is left out when the line is everywhere', () => {
    expect(firstLabel(from(8, 89, [18, 20], [26, 89], [34, 20]), label, 99)).toBeNull();
  });
});

describe('bubbleAt', () => {
  it('is centred above its place, and stays inside the chart', () => {
    expect(bubbleAt({ x: 150, y: 80 }, { width: 100, height: 28 }, 300)).toEqual({ x: 100, y: 38 });
    expect(bubbleAt({ x: 10, y: 20 }, { width: 100, height: 28 }, 300)).toEqual({ x: 0, y: -10 });
    expect(bubbleAt({ x: 290, y: 80 }, { width: 200, height: 28 }, 300)).toEqual({ x: 100, y: 38 });
    expect(bubbleAt({ x: 290, y: 80 }, { width: 300, height: 46 }, 300)).toEqual({ x: 0, y: 20 });
  });
});

describe('lastDateAt', () => {
  it('is under the last point, unless the first date or the edge is in the way', () => {
    expect(lastDateAt(200, 40, 60, 290)).toBe(200);
    expect(lastDateAt(180, 130, 100, 290)).toBe(188);
    expect(lastDateAt(280, 60, 60, 290)).toBe(260);
  });
});

describe('barChart', () => {
  const size = { width: 120, height: 98, top: 18 };

  it('spreads the bars evenly and scales them to the highest', () => {
    const { bars } = barChart([4, 2, 0], undefined, size);
    expect(bars).toEqual([
      { x: 8, y: 18, width: 24, height: 80 },
      { x: 48, y: 58, width: 24, height: 40 },
      { x: 88, y: 98, width: 24, height: 0 },
    ]);
  });

  it('keeps a goal that no bar reaches inside the chart', () => {
    const { bars, goalY } = barChart([1, 2], 4, size);
    expect(goalY).toBe(18);
    expect(bars[1].height).toBe(40);
  });

  it('puts the goal below higher bars', () => {
    expect(barChart([4], 2, size).goalY).toBe(58);
  });

  it('makes narrow bars when there are many, and draws nothing for only zeros', () => {
    const { bars } = barChart(Array(12).fill(0), undefined, size);
    expect(bars.every((bar) => bar.width === 6 && bar.height === 0)).toBe(true);
  });
});

describe('nearest', () => {
  it('finds the closest position', () => {
    expect(nearest([8, 50, 90], 60)).toBe(1);
    expect(nearest([8, 50, 90], 500)).toBe(2);
    expect(nearest([], 5)).toBeNull();
  });
});

describe('monthLabels', () => {
  it('names a month at its first week', () => {
    expect(monthLabels(['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09']))
      .toEqual(['Oct', '', '', '', 'Nov', '']);
  });

  it('leaves out a first month that would run into the next', () => {
    expect(monthLabels(['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04']))
      .toEqual(['', 'Dec', '', '', '', 'Jan']);
  });
});

describe('the names under the bars', () => {
  const HOURS = ['12 am', '3 am', '6 am', '9 am', 'noon', '3 pm', '6 pm', '9 pm'];
  const shown = (names: string[], width: number, scale: number) => shownNames(names, { column: width / names.length, size: 13 * scale }).filter(Boolean);

  it('are all there with room for them', () => {
    expect(shown(HOURS, 314, 1)).toEqual(HOURS);
    expect(shown(HOURS, 290, 1)).toEqual(HOURS);
    expect(shown(HOURS.slice(2), 290, 1.3)).toEqual(HOURS.slice(2));
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    expect(shown(days, 290, 1.3)).toEqual(days);
  });

  it('are every second one when they would run together', () => {
    expect(shownNames(HOURS, { column: 290 / 8, size: 13 * 1.3 })).toEqual(['12 am', '', '6 am', '', 'noon', '', '6 pm', '']);
    expect(shown(HOURS, 314, 1.3)).toEqual(['12 am', '6 am', 'noon', '6 pm']);
  });

  it('always have the marked one', () => {
    for (const [marked, name] of HOURS.entries()) {
      const names = shownNames(HOURS, { column: 290 / 8, size: 13 * 1.3, marked });
      expect(names[marked]).toBe(name);
      expect(names.filter(Boolean)).toHaveLength(4);
    }
    expect(shownNames(HOURS, { column: 290 / 8, size: 13, marked: 3 })).toEqual(HOURS);
  });

  it('stay when the bars between have none, as with months', () => {
    const months = ['Jan', '', '', '', 'Feb', '', '', '', 'Mar', '', '', ''];
    expect(shownNames(months, { column: 290 / 12, size: 13 * 1.3 })).toEqual(months);
  });
});
