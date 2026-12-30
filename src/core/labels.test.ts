import { describe, expect, it } from 'vitest';
import library from '../library/exercises.json';
import { readLabel } from './labels';
import type { LabelLine } from './labels';

const types = library.filter(({ kind }) => kind === 'machine' || kind === 'cable').sort((a, b) => a.common - b.common)
  .map(({ id, name }) => ({ id, name }));

/** Lines under each other, as [text, height]. */
const label = (...lines: [string, number][]): LabelLine[] => {
  let y = 0;
  return lines.map(([text, height]) => ({ text, height, x: 100, y: (y += height * 1.4) }));
};
const nameOf = (...lines: [string, number][]) => readLabel(label(...lines), types)?.name;
const typesOf = (name: string) => readLabel(label([name, 80]), types)!.types.map((one) => one.name);

describe('the name on a label', () => {
  it('leaves out the brand, the serial number, the weights and the instructions', () => {
    expect(nameOf(
      ['LIFE FITNESS', 60], ['Seated Leg Curl', 80], ['Model PL-2140', 60], ['S/N 48210377-120', 40], ['MAX LOAD 200 kg / 440 lb', 60],
      ['Start weight 15 lb', 60], ['Adjust the seat so the handles line up with the middle of', 40], ['www.example.com', 40],
    )).toBe('Seated Leg Curl');
  });

  it('leaves out a brand that is larger than the name, also without its space or with a letter misread', () => {
    expect(nameOf(['HAMMERSTRENGTH', 120], ['Chest Press', 60])).toBe('Chest Press');
    expect(nameOf(['TECHN0GYM', 120], ['Chest Press', 60])).toBe('Chest Press');
    expect(nameOf(['Matrix Leg Press', 60])).toBe('Leg Press');
  });

  it('takes known words over a larger name it does not know', () => {
    expect(nameOf(['STRIDON', 120], ['GLUTE DRIVE', 70])).toBe('Glute Drive');
  });

  it('leaves out warnings, however large', () => {
    expect(nameOf(
      ['LAT PULLDOWN', 80], ['WARNING', 110], ['SERIOUS INJURY CAN OCCUR IF STRUCK BY FALLING WEIGHT PLATES OR', 40],
      ['MOVING PARTS. Assume a risk of injury when using this equipment.', 40], ['2. Keep hands and hair clear of moving parts and cables.', 40],
      ['Never press', 85], ['DO NOT CURL', 85],
    )).toBe('Lat Pulldown');
  });

  it('puts a name over two or three lines together', () => {
    expect(nameOf(['ISO-LATERAL', 90], ['CHEST PRESS', 84], ['Model 12', 40])).toBe('Iso-Lateral Chest Press');
    expect(nameOf(['PLATE', 90], ['LOADED', 90], ['LEG PRESS', 90])).toBe('Plate Loaded Leg Press');
    expect(nameOf(['Triceps', 90], ['Extension', 90], ['Works the back of the upper arm', 40])).toBe('Triceps Extension');
  });

  it('does not take a line that is far away or much smaller along', () => {
    const [name, muscles] = label(['Leg Press', 90], ['Quadriceps', 40]);
    expect(readLabel([name, muscles], types)!.name).toBe('Leg Press');
    expect(readLabel([name, { ...muscles, text: 'Row', height: 90, y: 1500 }], types)!.name).toBe('Leg Press');
  });

  it('puts words of one line in order, whatever order they were read in', () => {
    expect(readLabel([
      { text: 'PRESS', x: 700, y: 96, height: 80 }, { text: 'LEG', x: 100, y: 104, height: 76 }, { text: '45°', x: 0, y: 100, height: 70 },
    ], types)!.name).toBe('45° Leg Press');
  });

  it('leaves out only the part beside the name', () => {
    expect(readLabel([
      { text: 'PRECOR', x: 0, y: 100, height: 80 }, { text: 'S/N 1234', x: 900, y: 100, height: 60 }, { text: 'LEG', x: 400, y: 104, height: 76 },
      { text: 'PRESS', x: 600, y: 104, height: 76 },
    ], types)!.name).toBe('Leg Press');
    expect(readLabel([{ text: 'HAMMER', x: 0, y: 100, height: 80 }, { text: 'STRENGTH', x: 400, y: 100, height: 80 }], types)).toBeNull();
  });

  it('writes capitals as a name, and leaves other names as they are', () => {
    expect(nameOf(['T-BAR ROW', 80])).toBe('T-Bar Row');
    expect(nameOf(['PECTORAL FLY / REAR DELTOID', 80])).toBe('Pectoral Fly / Rear Deltoid');
    expect(nameOf(['PECTORAL FLY /', 80], ['REAR DELTOID', 80])).toBe('Pectoral Fly / Rear Deltoid');
    expect(nameOf(['HIP ABDUCTION AND ADDUCTION', 80])).toBe('Hip Abduction and Adduction');
    expect(nameOf(['Seated row', 80])).toBe('Seated row');
    expect(nameOf(['DUAL', 80], ['Leg Press /', 80])).toBe('Dual Leg Press');
  });

  it('puts back a space that was lost, and a letter that was misread', () => {
    expect(nameOf(['CHESTPRESS', 80])).toBe('Chest Press');
    expect(nameOf(['LATPULLDOWN', 80])).toBe('Lat Pulldown');
    expect(nameOf(['SHOULOER PRESS', 80])).toBe('Shoulder Press');
    expect(nameOf(['TRICEPS EXTENSI0N', 80])).toBe('Triceps Extension');
  });

  it('does not guess between two words that are as close', () => {
    expect(nameOf(['HIP ABBUCTION', 80])).toBe('Hip Abduction');
    expect(nameOf(['HIP AXDUCTION', 80])).toBe('Hip Axduction');
  });

  it('gives an unknown name as it is, without a type', () => {
    expect(readLabel(label(['ZORBLAX', 80]), types)).toEqual({ name: 'Zorblax', types: [] });
  });

  it('gives nothing when there is no name', () => {
    expect(readLabel([], types)).toBeNull();
    expect(readLabel(label(['', 40], ['--', 40], ['12', 90], ['200 kg', 80], ['S/N 1234', 40]), types)).toBeNull();
    expect(readLabel(label(['MATRIX', 90], ['WARNING', 90], ['Read all instructions before use.', 40]), types)).toBeNull();
  });
});

describe('the likely types', () => {
  it('finds the type first', () => {
    for (const [name, type] of [
      ['LAT PULLDOWN', 'Lat Pulldown'], ['Leg Press', 'Leg Press'], ['45° LEG PRESS', 'Leg Press'], ['Seated Leg Curl', 'Seated Leg Curl'],
      ['PRONE LEG CURL', 'Lying Leg Curl'], ['LEG EXTENSION', 'Leg Extension'], ['Chest Press', 'Machine Chest Press'],
      ['ISO-LATERAL CHEST PRESS', 'Plate-Loaded Chest Press'], ['SHOULDER PRESS', 'Machine Shoulder Press'], ['OVERHEAD PRESS', 'Machine Shoulder Press'],
      ['PEC FLY', 'Pec Deck'], ['PECTORAL FLY / REAR DELTOID', 'Pec Deck'], ['REAR DELT', 'Reverse Pec Deck'], ['HIP ABDUCTION', 'Hip Abductor Machine'],
      ['HIP ADDUCTION', 'Hip Adductor Machine'], ['OUTER THIGH', 'Hip Abductor Machine'], ['INNER THIGH', 'Hip Adductor Machine'],
      ['GLUTE DRIVE', 'Hip Thrust Machine'], ['HIP THRUST', 'Hip Thrust Machine'], ['ABDOMINAL CRUNCH', 'Ab Crunch Machine'],
      ['ABDOMINAL', 'Ab Crunch Machine'], ['TRICEPS EXTENSION', 'Machine Triceps Extension'], ['ARM CURL', 'Machine Biceps Curl'],
      ['SEATED ROW', 'Seated Row Machine'], ['STANDING CALF', 'Standing Calf Raise Machine'], ['SEATED CALF', 'Seated Calf Raise'],
      ['LATERAL RAISE', 'Machine Lateral Raise'], ['HACK SQUAT', 'Hack Squat Machine'], ['SEATED DIP', 'Dip Machine'],
      ['INCLINE PRESS', 'Plate-Loaded Incline Press'], ['HIGH ROW', 'Plate-Loaded High Row'], ['PREACHER CURL', 'Machine Preacher Curl'],
    ]) expect([name, typesOf(name)[0]]).toEqual([name, type]);
  });

  it('gives each half of a machine for two exercises', () => {
    expect(typesOf('PEC FLY / REAR DELT').slice(0, 2).sort()).toEqual(['Pec Deck', 'Reverse Pec Deck']);
    expect(typesOf('LEG EXTENSION & SEATED LEG CURL').slice(0, 2).sort()).toEqual(['Leg Extension', 'Seated Leg Curl']);
  });

  it('gives at most five, each once', () => {
    const found = typesOf('PRESS');
    expect(found).toHaveLength(5);
    expect(new Set(found).size).toBe(5);
  });
});
