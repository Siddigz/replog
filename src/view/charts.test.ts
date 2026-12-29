import { describe, expect, it } from 'vitest';
import { barChart, lineChart, monthLabels, nearest } from './charts';

describe('lineChart', () => {
  const size = { width: 320, height: 100, right: 60 };

  it('goes from the left edge to the room kept for the last value', () => {
    const { line } = lineChart([165, 170, 185], [], size);
    expect(line.map((point) => point.x)).toEqual([8, 134, 260]);
  });

  it('puts the highest value at the top and the lowest above the axis', () => {
    const { line } = lineChart([165, 175, 185], [], size);
    expect(line.map((point) => point.y)).toEqual([14, 52, 90].reverse());
  });

  it('gives the dots and the line one scale', () => {
    const { line, dots } = lineChart([10, 20], [0, 40], size);
    expect(dots.map((point) => point.y)).toEqual([90, 14]);
    expect(line.map((point) => point.y)).toEqual([71, 52]);
  });

  it('draws equal values as a level line in the middle', () => {
    expect(lineChart([80, 80], [], size).line.map((point) => point.y)).toEqual([52, 52]);
  });

  it('copes with one value and with none', () => {
    expect(lineChart([80], [], size).line).toEqual([{ x: 8, y: 52 }]);
    expect(lineChart([], [], size).line).toEqual([]);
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
