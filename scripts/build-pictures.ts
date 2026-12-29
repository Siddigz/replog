// Recolours Everkinetic's drawings for the dark screens, as src/library/pictures.json says, and writes
// assets/exercises/*.webp and src/ui/pictures.ts.
// Usage: node scripts/build-pictures.ts <folder for the source drawings, which fetches the missing ones>
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

/** Points are in thousandths of the drawing's longer side, from its top left corner. */
type Point = [x: number, y: number];

export interface Picture {
  source?: string;                      // the drawing's name at the source
  drawing?: string;                     // or one of our own, from DRAWINGS
  red?: Point[][];                      // where the main muscle is
  gaps?: Point[];                       // a point in each see-through space that the outline closes off
  seals?: Point[][];                    // lines that close the figure where the drawing leaves it open
  crop?: Crop;                          // what lists show, where listCrop does not choose well
}

type Crop = 'whole' | [x: number, y: number, width: number, height: number];
interface Box { left: number; top: number; width: number; height: number }

const SOURCE = 'https://raw.githubusercontent.com/everkinetic/data/HEAD/src/images-web/';
const LONGER_SIDE = 480;
const LIST_SIDE = 300;
const LIST_SHAPE = 74 / 86;               // height by width of the place in a list
const OUTLINE = [227, 231, 235];
const FIGURE = [69, 81, 93];
const RED = [196, 74, 69];
const DARK = 150;                       // anything darker is a line

/** Our own drawings of the equipment, for the exercises that the source has no drawing of. 480 units square. */
const draw = (shapes: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="960" viewBox="0 0 480 480">`
  + `<g fill="rgb(${FIGURE})" stroke="rgb(${OUTLINE})" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">`
  + `${shapes}</g></svg>`;

const BENCH = '<path d="M120 380v60M360 380v60M85 440h70M325 440h70"/><rect x="60" y="335" width="360" height="45" rx="20"/>';

/** A cable column with its pulley at the given height and what hangs on the cable, drawn around 0,0. */
const cable = (y: number, end: [x: number, y: number], attachment: string) => draw(
  '<rect x="30" y="435" width="190" height="25" rx="6"/><rect x="50" y="20" width="60" height="415" rx="6"/>'
  + '<path d="M80 45v365"/>'
  + `<path d="M150 ${y}L${end}"/><rect x="95" y="${y - 14}" width="45" height="28" rx="6"/><circle cx="150" cy="${y}" r="24"/>`
  + `<circle cx="150" cy="${y}" r="5"/><g transform="translate(${end})">${attachment}</g>`);
const HANDLE = '<path d="M0 0L70 -42V42Z" fill="none"/><rect x="58" y="-52" width="26" height="104" rx="12"/>'
  + '<circle r="9"/>';

const DRAWINGS: Record<string, string> = {
  'cable-rope-face': cable(120, [270, 140],
    '<path d="M0 0L125 -50M0 0L125 60" stroke-width="24"/><path d="M0 0L125 -50M0 0L125 60" stroke="rgb(69,81,93)" stroke-width="10"/>'
    + '<circle cx="135" cy="-54" r="20"/><circle cx="135" cy="65" r="20"/><circle r="12"/>'),
  'cable-bar-low': cable(390, [300, 300],
    '<rect x="-110" y="-32" width="250" height="20" rx="10" transform="rotate(-14)"/><path d="M0 0L-5 -14"/><circle r="9"/>'),
  'cable-handle-high': cable(80, [310, 200], `<g transform="rotate(37)">${HANDLE}</g>`),
  'cable-handle-chest': cable(210, [320, 210], HANDLE),
  'cable-ankle-strap': cable(400, [300, 385],
    '<path d="M20 -45C20 -65 130 -65 130 -45V35C130 55 20 55 20 35Z"/><ellipse cx="75" cy="-45" rx="55" ry="16"/>'
    + '<path d="M20 5C20 25 130 25 130 5"/><circle cx="8" r="14" fill="none"/>'),
  'captains-chair': draw(
    '<rect x="70" y="435" width="340" height="25" rx="8"/><rect x="95" y="190" width="28" height="245"/>'
    + '<rect x="357" y="190" width="28" height="245"/><rect x="110" y="385" width="260" height="22"/>'
    + '<rect x="185" y="30" width="110" height="240" rx="22"/><rect x="123" y="235" width="62" height="18"/>'
    + '<rect x="295" y="235" width="62" height="18"/><rect x="60" y="170" width="98" height="36" rx="16"/>'
    + '<rect x="322" y="170" width="98" height="36" rx="16"/><rect x="68" y="105" width="22" height="65" rx="10"/>'
    + '<rect x="390" y="105" width="22" height="65" rx="10"/>'),
  'wrist-curl-barbell': draw(`${BENCH}<rect x="20" y="222" width="440" height="16" rx="8"/>`
    + '<rect x="84" y="150" width="30" height="160" rx="10"/><rect x="62" y="175" width="22" height="110" rx="8"/>'
    + '<rect x="366" y="150" width="30" height="160" rx="10"/><rect x="396" y="175" width="22" height="110" rx="8"/>'),
  'wrist-curl-dumbbell': draw(`${BENCH}<rect x="190" y="228" width="100" height="24"/>`
    + '<rect x="130" y="190" width="28" height="100" rx="10"/><rect x="158" y="175" width="36" height="130" rx="10"/>'
    + '<rect x="322" y="190" width="28" height="100" rx="10"/><rect x="286" y="175" width="36" height="130" rx="10"/>'),
  nordic: draw('<rect x="30" y="385" width="420" height="30" rx="8"/><rect x="190" y="340" width="230" height="45" rx="20"/>'
    + '<rect x="78" y="250" width="22" height="135"/><rect x="50" y="365" width="78" height="20" rx="6"/>'
    + '<circle cx="110" cy="265" r="38"/><circle cx="110" cy="265" r="10"/>'),
  'glute-ham-bench': draw('<path d="M60 440H420" stroke-width="24"/><path d="M60 440H420" stroke="rgb(69,81,93)" stroke-width="10"/>'
    + '<rect x="318" y="230" width="26" height="205"/><rect x="118" y="180" width="26" height="255"/>'
    + '<rect x="130" y="290" width="200" height="22"/><path d="M240 235C240 135 420 135 420 235Z"/>'
    + '<rect x="62" y="130" width="24" height="150" rx="8"/><rect x="80" y="235" width="50" height="18"/>'
    + '<circle cx="150" cy="165" r="32"/><circle cx="150" cy="165" r="8"/><circle cx="150" cy="238" r="32"/>'
    + '<circle cx="150" cy="238" r="8"/>'),
  kettlebell: draw('<path fill-rule="evenodd" d="M150 240L125 120C115 60 150 40 190 40H290C330 40 365 60 355 120L330 240Z'
    + 'M185 215L168 125C163 95 175 85 200 85H280C305 85 317 95 312 125L295 215Z"/>'
    + '<path d="M165 440C60 370 90 190 240 190S420 370 315 440Z"/><path d="M135 300C145 260 175 240 205 235" fill="none"/>'),
  'medicine-ball': draw('<circle cx="240" cy="240" r="185"/><path d="M64 185C170 235 310 235 416 185M64 295C170 345 310 345 416 295'
    + 'M240 56V222M240 332V424" fill="none"/>'),
  plates: draw('<ellipse cx="290" cy="240" rx="120" ry="190"/><ellipse cx="250" cy="240" rx="120" ry="190"/>'
    + '<ellipse cx="190" cy="240" rx="120" ry="190"/><ellipse cx="190" cy="240" rx="88" ry="145" fill="none"/>'
    + '<ellipse cx="190" cy="240" rx="20" ry="32"/>'),
};

/** 1 for each pixel outside the figure. Lines count as thicker than they are, so that small breaks do not leak. */
function outside(light: Uint8Array, width: number, height: number, picture: Picture): Uint8Array {
  const unit = Math.max(width, height) / 1000;
  const reach = Math.max(1, Math.round(3 * unit));
  const line = new Uint8Array(light.length);
  for (let p = 0; p < light.length; p++) line[p] = light[p] < DARK ? 1 : 0;
  for (const seal of picture.seals ?? []) {
    for (let i = 1; i < seal.length; i++) {
      const [[x1, y1], [x2, y2]] = [seal[i - 1], seal[i]];
      const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) * unit * 2);
      for (let s = 0; s <= steps; s++) {
        const x = Math.round((x1 + ((x2 - x1) * s) / steps) * unit);
        const y = Math.round((y1 + ((y2 - y1) * s) / steps) * unit);
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const [sx, sy] = [Math.min(width - 1, x + dx), Math.min(height - 1, y + dy)];
          line[sy * width + sx] = 1;
        }
      }
    }
  }

  const wide = new Uint8Array(light.length);
  for (let p = 0; p < light.length; p++) {
    if (!line[p]) continue;
    const x = p % width;
    wide.fill(1, p - Math.min(x, reach), p + Math.min(width - 1 - x, reach) + 1);
  }
  const wall = new Uint8Array(light.length);
  for (let p = 0; p < light.length; p++) {
    if (!wide[p]) continue;
    for (let q = p - width * reach; q <= p + width * reach; q += width) if (q >= 0 && q < light.length) wall[q] = 1;
  }

  const out = new Uint8Array(light.length);
  let edge: number[] = [];
  const visit = (p: number, blocked: Uint8Array, next: number[]) => {
    if (out[p] || blocked[p]) return;
    out[p] = 1;
    next.push(p);
  };
  const spread = (p: number, blocked: Uint8Array, next: number[]) => {
    const x = p % width;
    if (x > 0) visit(p - 1, blocked, next);
    if (x < width - 1) visit(p + 1, blocked, next);
    if (p >= width) visit(p - width, blocked, next);
    if (p < width * (height - 1)) visit(p + width, blocked, next);
  };
  for (let x = 0; x < width; x++) [x, (height - 1) * width + x].forEach((p) => visit(p, wall, edge));
  for (let y = 0; y < height; y++) [y * width, y * width + width - 1].forEach((p) => visit(p, wall, edge));
  for (const [x, y] of picture.gaps ?? []) {
    const p = Math.round(y * unit) * width + Math.round(x * unit);
    if (line[p]) throw new Error(`${picture.source}: the gap at ${x},${y} is on a line`);
    visit(p, line, edge);
  }
  const reached = [...edge];
  while (edge.length) {
    const p = edge.pop()!;
    reached.push(p);
    spread(p, wall, edge);
  }
  edge = reached;                       // back to the real lines
  for (let step = 0; step <= reach * 2; step++) {
    const next: number[] = [];
    for (const p of edge) spread(p, line, next);
    edge = next;
  }
  return out;
}

/** How red each pixel is, with a soft edge. */
async function redness(width: number, height: number, areas: Point[][]): Promise<Uint8Array> {
  const unit = Math.max(width, height) / 1000;
  const shapes = areas.map((area) => `<polygon points="${area.map(([x, y]) => `${x * unit},${y * unit}`).join(' ')}"/>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`
    + `<rect width="100%" height="100%"/><g fill="#fff">${shapes.join('')}</g></svg>`;
  return sharp(Buffer.from(svg)).blur(Math.max(0.5, 5 * unit)).extractChannel(0).raw().toBuffer();
}

export async function recolour(file: string, picture: Picture): Promise<Buffer> {
  const { data: light, info: { width, height } } = await sharp(file)
    .flatten({ background: '#fff' }).greyscale().extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  const out = outside(light, width, height, picture);
  const red = await redness(width, height, picture.red ?? []);
  const pixels = Buffer.alloc(width * height * 4);
  for (let p = 0; p < light.length; p++) {
    const ink = 1 - light[p] / 255;
    for (let c = 0; c < 3; c++) {
      const figure = FIGURE[c] + ((RED[c] - FIGURE[c]) * red[p]) / 255;
      pixels[p * 4 + c] = out[p] ? OUTLINE[c] : figure + (OUTLINE[c] - figure) * ink;
    }
    pixels[p * 4 + 3] = out[p] ? 255 * ink : 255;
  }
  return sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

const trim = (image: Buffer) => sharp(image).trim({ background: '#0000', threshold: 1 }).png().toBuffer({ resolveWithObject: true });

async function finish(image: Buffer, side: number): Promise<Buffer> {
  const { data } = await trim(image);
  return sharp(data).resize(side, side, { fit: 'inside' }).webp({ quality: 82 }).toBuffer();
}

/**
 * The part of a drawing that lists show, or the muscle would be too small to see. Of a tall drawing that is up to
 * half of the height, around the red. The width stays, because arms and equipment reach to the sides.
 */
export function listCrop(bounds: Box, red: Point[][]): Box {
  const height = Math.max(bounds.width * LIST_SHAPE, bounds.height / 2);
  if (red.length === 0 || height >= bounds.height) return bounds;
  const ys = red.flat().map(([, y]) => y);
  const middle = (Math.min(...ys) + Math.max(...ys)) / 2;
  const lowest = bounds.top + bounds.height - height;
  return { ...bounds, top: Math.min(lowest, Math.max(bounds.top, middle - height / 2)), height };
}

/** The part for lists, cut out of a recoloured drawing. */
async function cropped(image: Buffer, { red = [], crop }: Picture): Promise<Buffer> {
  if (crop === 'whole') return image;
  const { width = 0, height = 0 } = await sharp(image).metadata();
  const unit = Math.max(width, height) / 1000;
  const { info } = await trim(image);
  const box = crop
    ? { left: crop[0], top: crop[1], width: crop[2], height: crop[3] }
    : listCrop({
      left: -(info.trimOffsetLeft ?? 0) / unit, top: -(info.trimOffsetTop ?? 0) / unit, width: info.width / unit, height: info.height / unit,
    }, red);
  const left = Math.max(0, Math.round(box.left * unit));
  const top = Math.max(0, Math.round(box.top * unit));
  return sharp(image).extract({
    left, top, width: Math.min(width - left, Math.round(box.width * unit)), height: Math.min(height - top, Math.round(box.height * unit)),
  }).png().toBuffer();
}

async function sourceFile(folder: string, name: string): Promise<string> {
  const file = join(folder, `${name}.png`);
  if (!existsSync(file)) {
    const answer = await fetch(`${SOURCE}${name}.png`);
    if (!answer.ok) throw new Error(`${name}: the source answered ${answer.status}`);
    writeFileSync(file, Buffer.from(await answer.arrayBuffer()));
  }
  return file;
}

interface Shown {
  start: string;
  end: string | null;
  list?: 'end';                         // small pictures show the end, where that tells the exercise apart better
}

/** The phone's bundler only takes files that are named in the code, so each one gets its own line. */
function pictureCode(files: string[], shown: Record<string, Shown>): string {
  return `// Made by scripts/build-pictures.ts from src/library/pictures.json. Do not change it by hand.
type ImageSource = number;

const files = {
${files.map((key) => `  '${key}': require('../../assets/exercises/${key}.webp') as ImageSource,`).join('\n')}
};

const pictures: Record<string, {
  start: keyof typeof files;
  end: keyof typeof files | null;
  list: keyof typeof files;
}> = {
${Object.entries(shown).map(([id, { start, end, list }]) =>
    `  '${id}': { start: '${start}', end: ${end === null ? null : `'${end}'`}, list: '${list === 'end' ? end : start}-list' },`).join('\n')}
};

/** False for an exercise that the owner added. */
export const hasPicture = (exerciseId: string): boolean => Object.hasOwn(pictures, exerciseId);

/** The drawings of a library exercise. Some have only one position. \`list\` is the clearest one, cropped for a small size. */
export function pictureOf(exerciseId: string): { start: ImageSource; end: ImageSource | null; list: ImageSource } {
  const picture = pictures[exerciseId];
  if (!picture) throw new Error(\`No picture for "\${exerciseId}"\`);
  return { start: files[picture.start], end: picture.end && files[picture.end], list: files[picture.list] };
}
`;
}

async function build(folder: string): Promise<void> {
  const { pictures, exercises }: { pictures: Record<string, Picture>; exercises: Record<string, Shown> } =
    JSON.parse(readFileSync(new URL('../src/library/pictures.json', import.meta.url), 'utf8'));
  const assets = new URL('../assets/exercises/', import.meta.url);
  mkdirSync(folder, { recursive: true });
  mkdirSync(assets, { recursive: true });
  for (const name of readdirSync(assets)) {
    if (name.endsWith('.webp')) rmSync(new URL(name, assets));
  }
  const inLists = new Set(Object.values(exercises).map(({ start, end, list }) => (list === 'end' ? end : start)));
  const files: string[] = [];
  let size = 0;
  const write = async (name: string, image: Buffer, side: number) => {
    const file = await finish(image, side);
    writeFileSync(new URL(`${name}.webp`, assets), file);
    files.push(name);
    size += file.length;
  };
  for (const [key, picture] of Object.entries(pictures)) {
    const image = picture.source
      ? await recolour(await sourceFile(folder, picture.source), picture)
      : Buffer.from(DRAWINGS[picture.drawing!]);
    await write(key, image, LONGER_SIDE);
    if (inLists.has(key)) await write(`${key}-list`, picture.source ? await cropped(image, picture) : image, LIST_SIDE);
  }
  writeFileSync(new URL('../src/ui/pictures.ts', import.meta.url), pictureCode(files, exercises));
  console.log(`Wrote ${files.length} pictures, ${(size / 1024 / 1024).toFixed(1)} MB`);
}

if (import.meta.main) {
  const folder = process.argv[2];
  if (!folder) {
    console.error('Usage: node scripts/build-pictures.ts <folder for the source drawings>');
    process.exit(1);
  }
  await build(folder);
}
