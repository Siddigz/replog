// The body figure, front and back, and which muscle a tap on it means.
import type { Muscle } from '../core/types';

export const BODY_WIDTH = 160;
export const BODY_HEIGHT = 165;
/** Each side is this wide, with its middle at half of it. */
export const SIDE_WIDTH = 80;

export interface Shape { d: string; muscle: Muscle }

const NECK = 'M35 21H40.5V29H35Z';
const UPPER_ARM = 'M15 46Q10 56 11 68Q17 70 19 66Q22 56 21 48Z';
const FOREARM = 'M11 71Q7 82 8 94L13 95Q18 82 18 70Z';
const LOWER_LEG = 'M37 126Q31 128 28 127Q27 145 31 162L36 163Q39 145 37 126Z';

// The neck reaches past the middle, or a seam would show between the halves.
/** The left half of each side. The right half is its mirror image. */
export const SHAPES: { front: Shape[]; back: Shape[] } = {
  front: [
    { muscle: 'neck', d: NECK },
    { muscle: 'shoulders', d: 'M39 31H30Q18 32 16 44Q22 47 27 41Q31 36 39 35Z' },
    { muscle: 'chest', d: 'M39 37Q30 37 26 45Q26 56 39 57Z' },
    { muscle: 'abdominals', d: 'M39 59H28Q28 74 31 84H39Z' },
    { muscle: 'biceps', d: UPPER_ARM },
    { muscle: 'forearms', d: FOREARM },
    { muscle: 'quadriceps', d: 'M34 87H30Q24 100 27 122Q33 126 38 121L37.8 112Z' },
    { muscle: 'adductors', d: 'M39 87H35.8L38.6 107Z' },
    { muscle: 'calves', d: LOWER_LEG },
  ],
  back: [
    { muscle: 'neck', d: NECK },
    { muscle: 'shoulders', d: 'M28.5 31.1Q18 32 16 44Q22 47 27 41Q28.4 39.2 30.4 37.9Z' },
    { muscle: 'traps', d: 'M39 31H30.5L32.4 38Q36 43 36.6 50L39 57Z' },
    { muscle: 'middle back', d: 'M30.6 39.8Q28 41.2 26 43Q25.5 47.5 25.8 52L36.8 57.4L34.6 50.5Q34.2 44.5 30.6 39.8Z' },
    { muscle: 'lats', d: 'M25.9 54.3Q27 65 32 74L39 76V60.7Z' },
    { muscle: 'lower back', d: 'M39 78L33 76Q30 80 31 85H39Z' },
    { muscle: 'triceps', d: UPPER_ARM },
    { muscle: 'forearms', d: FOREARM },
    { muscle: 'abductors', d: 'M35.4 87H30Q27.2 91 26.7 96.2Z' },
    { muscle: 'glutes', d: 'M39 87H37.7L26.8 98.4Q26.8 99.7 27 101Q33 105 39 102Z' },
    { muscle: 'hamstrings', d: 'M39 104Q33 107 27 104Q26 114 28 123Q34 126 38 122Z' },
    { muscle: 'calves', d: LOWER_LEG },
  ],
};

interface Point { x: number; y: number }

/** The outline as corners. Only the commands used above: M, L, H, V, Q and Z, all with absolute positions. */
function outline(d: string): Point[] {
  const corners: Point[] = [];
  for (const [, command, rest] of d.matchAll(/([MLHVQ])([^MLHVQZ]*)/g)) {
    const n = rest.trim().split(/\s+/).map(Number);
    const from = corners[corners.length - 1];
    if (command === 'H') corners.push({ x: n[0], y: from.y });
    else if (command === 'V') corners.push({ x: from.x, y: n[0] });
    else if (command === 'Q') {
      for (let t = 0.125; t <= 1; t += 0.125) {
        const curve = (a: number, b: number, c: number) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t ** 2 * c;
        corners.push({ x: curve(from.x, n[0], n[2]), y: curve(from.y, n[1], n[3]) });
      }
    } else corners.push({ x: n[0], y: n[1] });
  }
  return corners;
}

/** The centre of a shape's area. */
export function middleOf(d: string): Point {
  const corners = outline(d);
  let area = 0, x = 0, y = 0;
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    x += (a.x + b.x) * cross;
    y += (a.y + b.y) * cross;
  });
  return { x: x / (3 * area), y: y / (3 * area) };
}

/** How far a point is from a shape, 0 when inside. */
function distance({ x, y }: Point, corners: Point[]): number {
  let inside = false;
  let least = Infinity;
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    if (a.y > y !== b.y > y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) inside = !inside;
    const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const along = length ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length)) : 0;
    least = Math.min(least, Math.hypot(x - a.x - along * (b.x - a.x), y - a.y - along * (b.y - a.y)));
  });
  return inside ? 0 : least;
}

const OUTLINES = {
  front: SHAPES.front.map(({ d, muscle }) => ({ muscle, corners: outline(d) })),
  back: SHAPES.back.map(({ d, muscle }) => ({ muscle, corners: outline(d) })),
};

// Some muscles are smaller than a fingertip, so a tap this close to one still counts.
const REACH = 7;

/** The muscle at or closest to a point, front at the left and back at the right. Null when none is near. */
export function muscleAt(x: number, y: number): Muscle | null {
  const side = x < SIDE_WIDTH ? OUTLINES.front : OUTLINES.back;
  const across = x % SIDE_WIDTH;
  const point = { x: Math.min(across, SIDE_WIDTH - across), y };
  let best: Muscle | null = null;
  let least = REACH;
  for (const { muscle, corners } of side) {
    const away = distance(point, corners);
    if (away < least) [best, least] = [muscle, away];
  }
  return best;
}
