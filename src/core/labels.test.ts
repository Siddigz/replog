import { describe, expect, it } from 'vitest';
import library from '../library/exercises.json';
import { readLabel } from './labels';
import type { LabelLine } from './labels';

const types = library.filter(({ kind }) => kind === 'machine' || kind === 'cable').sort((a, b) => a.common - b.common)
  .map(({ id, name }) => ({ id, name }));

/** A line of letters that are about half as wide as high. */
const at = (text: string, left: number, y: number, height = 80): LabelLine => ({ text, left, right: left + text.length * height * 0.55, y, height });
/** Lines under each other, as [text, height]. */
const label = (...lines: [string, number][]): LabelLine[] => {
  let y = 0;
  return lines.map(([text, height]) => at(text, 100, (y += height * 1.4), height));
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
    expect(readLabel([name, at('Row', 100, 1500, 90)], types)!.name).toBe('Leg Press');
  });

  it('puts words of one line in order, whatever order they were read in', () => {
    expect(readLabel([
      at('PRESS', 330, 96), at('LEG', 160, 104, 76), at('45°', 0, 100, 70),
    ], types)!.name).toBe('45° Leg Press');
  });

  it('leaves out only the part beside the name', () => {
    expect(readLabel([
      at('PRECOR', 0, 100), at('S/N 1234', 800, 100, 60), at('LEG', 300, 104, 76), at('PRESS', 470, 104, 76),
    ], types)!.name).toBe('Leg Press');
    expect(readLabel([at('HAMMER', 0, 100), at('STRENGTH', 300, 100)], types)).toBeNull();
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

describe('the parts of a name', () => {
  /** Beside each other, with this many times their height between them. */
  const beside = (gap: number, y: number, ...texts: string[]): LabelLine[] => {
    let left = 100;
    return texts.map((text) => {
      const line = at(text, left, y);
      left = line.right + gap * 80;
      return line;
    });
  };
  const nameIn = (...lines: LabelLine[]) => readLabel(lines, types)?.name;

  it('go together when they stand wide apart', () => {
    for (const gap of [0.3, 0.8, 1, 1.1]) {
      expect(nameIn(...beside(gap, 100, 'LEG', 'PRESS'))).toBe('Leg Press');
      expect(nameIn(...beside(gap, 100, 'LAT', 'PULLDOWN'))).toBe('Lat Pulldown');
      expect(nameIn(...beside(gap, 100, 'SEATED', 'CALF', 'RAISE'))).toBe('Seated Calf Raise');
    }
    expect(nameIn(...beside(1, 100, 'LEG', 'EXTENSION'), at('EXTENSION DES JAMBES', 100, 210))).toBe('Leg Extension');
  });

  it('do not when they are another name, a list of muscles, or French', () => {
    expect(nameIn(...beside(1, 100, 'LEG PRESS', 'QUADS'))).toBe('Leg Press');
    expect(nameIn(...beside(1, 100, 'QUADS', 'LEG PRESS'))).toBe('Leg Press');
    expect(nameIn(...beside(1, 100, 'LEG PRESS', 'CALF RAISE'))).toBe('Leg Press');
    expect(nameIn(...beside(1, 100, 'LEG PRESS', 'PRESSE À JAMBES'))).toBe('Leg Press');
    expect(nameIn(...beside(1, 100, 'CALF', 'EXTENSION'), at('RAISE', 100, 210), at('DES MOLLETS', 380, 210))).toBe('Calf Raise');
    expect(nameIn(...beside(1, 100, 'EXTENSION', 'CALF'), at('DES MOLLETS', 60, 210), at('RAISE', 576, 210))).toBe('Calf Raise');
  });

  it('have the part of the body above them, unless that is a list', () => {
    expect(nameOf(['CHEST', 80], ['SUPPORTED ROW', 80])).toBe('Chest Supported Row');
    expect(nameOf(['GLUTE', 80], ['HAM RAISE', 80])).toBe('Glute Ham Raise');
    expect(nameOf(['CHEST', 80], ['SEATED ROW', 80])).toBe('Seated Row');
    expect(nameOf(['BACK', 80], ['CHEST SUPPORTED ROW', 80])).toBe('Chest Supported Row');
    expect(nameOf(['GLUTES', 80], ['SUPPORTED ROW', 80])).toBe('Supported Row');
    expect(nameOf(['LEG PRESS', 80], ['CHEST', 80], ['SUPPORTED ROW', 60])).toBe('Leg Press');
  });

  it('are there once when one word is also written as two', () => {
    for (const other of ['PULL-OVER', 'PULL OVER']) {
      for (const [one, two] of [['PULLOVER', other], [other, 'PULLOVER']]) {
        expect(nameOf([one, 80], [two, 80])).toMatch(/^Pull-?\s?over$/i);
        expect(nameOf([`${one} / ${two}`, 80])).toBe('Pullover');
        for (const gap of [0.3, 1, 5]) expect(nameIn(...beside(gap, 100, one, two))).toBe('Pullover');
      }
    }
    expect(nameOf(['PULL-OVER', 80])).toBe('Pull-Over');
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
      ['ASSISTED CHIN DIP', 'Dip Machine'], ['DIP / CHIN ASSIST', 'Dip Machine'], ['GLUTE EXTENSION', 'Cable Glute Kickback'],
      ['ARM EXTENSION', 'Machine Triceps Extension'], ['SMITH MACHINE', 'Smith Machine Squat'], ['VERTICAL TRACTION', 'Lat Pulldown'],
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

describe('a label in English and French', () => {
  const alone = (name: string) => readLabel([at(name, 100, 100)], types)!;
  const pairs: [string, string][] = [
    ['SEATED LEG PRESS', 'PRESSE À JAMBES ASSISE'], ['LEG PRESS', 'PRESSE À JAMBES'], ['CALF RAISE', 'ÉLÉVATION DES MOLLETS'],
    ['CALF EXTENSION', 'EXTENSION DES MOLLETS'], ['LEG EXTENSION', 'EXTENSION DES JAMBES'], ['HIP ABDUCTION', 'ABDUCTION DES HANCHES'],
    ['CHEST PRESS', 'PRESSE PECTORALE'], ['TRICEPS EXTENSION', 'EXTENSION DES TRICEPS'], ['TRICEPS EXTENSION', 'EXTENSION TRICEPS'],
    ['LATERAL RAISE', 'ÉLÉVATION LATÉRALE'], ['SHOULDER PRESS', 'DÉVELOPPÉ ÉPAULES'], ['LAT PULLDOWN', 'TIRAGE VERTICAL'],
  ];
  const places: [string, (english: string, french: string) => LabelLine[]][] = [
    ['under it', (english, french) => [at(english, 100, 100), at(french, 100, 210)]],
    ['above it', (english, french) => [at(french, 100, 100), at(english, 100, 210)]],
    ['beside it', (english, french) => [at(english, 100, 100), at(french, 1200, 103)]],
    ['before it', (english, french) => [at(french, 100, 100), at(english, 1500, 97)]],
    ['smaller under it', (english, french) => [at(english, 100, 100), at(french, 100, 200, 60)]],
    ['larger under it', (english, french) => [at(english, 100, 100), at(french, 100, 210, 90)]],
    ['on the same line', (english, french) => [at(`${english} ${french}`, 100, 100)]],
    ['after a slash', (english, french) => [at(`${english} / ${french}`, 100, 100)]],
  ];
  for (const [place, lines] of places) {
    it(`gives the English name alone, with the French ${place}`, () => {
      for (const [english, french] of pairs) expect(readLabel(lines(english, french), types)).toEqual(alone(english));
    });
  }

  it('knows where the French starts on one line', () => {
    expect(readLabel([at('HACK SQUAT SQUAT HACK', 100, 100)], types)).toEqual(alone('HACK SQUAT'));
    expect(readLabel([at('ASSISTED CHIN DIP TRACTION RÉPULSION', 100, 100), at('ASSISTÉE', 1300, 180)], types)).toEqual(alone('ASSISTED CHIN DIP'));
    expect(readLabel([at('VERTICAL TRACTION', 100, 100), at('TRACTION VERTICALE', 100, 210)], types)).toEqual(alone('VERTICAL TRACTION'));
    expect(readLabel([at('BELT SQUAT / SQUAT À CEINTURE', 100, 100)], types)).toEqual(alone('BELT SQUAT'));
    expect(readLabel([at('SQUAT PENDULAIRE', 100, 100), at('PENDULUM SQUAT', 100, 210)], types)).toEqual(alone('PENDULUM SQUAT'));
    // Two columns that stand less than a letter's height apart.
    expect(readLabel([at('BACK', 100, 100), at('EXTENSION DU', 566, 100), at('EXTENSION', 100, 210), at('DOS', 566, 210)], types)).toEqual(alone('BACK EXTENSION'));
  });

  it('reads French without its accents too', () => {
    expect(readLabel([at('LEG PRESS', 100, 100), at('PRESSE A JAMBES', 100, 210)], types)).toEqual(alone('LEG PRESS'));
    expect(readLabel([at('CALF RAISE', 100, 100), at('ELEVATION DES MOLLETS', 100, 210)], types)).toEqual(alone('CALF RAISE'));
  });

  it('keeps names over two lines apart', () => {
    const wanted = alone('SEATED LEG PRESS');
    expect(readLabel([at('SEATED', 100, 100), at('LEG PRESS', 100, 210), at('PRESSE À', 1000, 100), at('JAMBES ASSISE', 1000, 210)], types)).toEqual(wanted);
    expect(readLabel([at('SEATED', 100, 100), at('LEG PRESS', 100, 210), at('PRESSE À', 100, 320), at('JAMBES ASSISE', 100, 430)], types)).toEqual(wanted);
    expect(readLabel([at('LEG', 100, 100), at('EXTENSION', 100, 210), at('EXTENSION', 100, 320), at('DES JAMBES', 100, 430)], types))
      .toEqual(alone('LEG EXTENSION'));
    expect(readLabel([at('EXTENSION', 100, 100), at('DES MOLLETS', 100, 210), at('CALF', 100, 320), at('RAISE', 100, 430)], types)).toEqual(alone('CALF RAISE'));
    expect(readLabel([at('CALF RAISE', 100, 100), at('EXTENSION', 100, 210), at('DES MOLLETS', 100, 320)], types)).toEqual(alone('CALF RAISE'));
  });

  it('takes the French name when there is no other, and still finds the type', () => {
    for (const [name, written, type] of [
      ['PRESSE À JAMBES', 'Presse à jambes', 'Leg Press'], ['Presse à cuisses', 'Presse à cuisses', 'Leg Press'],
      ['EXTENSION DES JAMBES', 'Extension des jambes', 'Leg Extension'], ['FLEXION DES JAMBES ASSISE', 'Flexion des jambes assise', 'Seated Leg Curl'],
      ['PRESSE PECTORALE', 'Presse pectorale', 'Machine Chest Press'], ['DÉVELOPPÉ ÉPAULES', 'Développé épaules', 'Machine Shoulder Press'],
      ['TIRAGE VERTICAL', 'Tirage vertical', 'Lat Pulldown'], ['TIRAGE HORIZONTAL', 'Tirage horizontal', 'Seated Row Machine'],
      ['ÉLÉVATION DES MOLLETS DEBOUT', 'Élévation des mollets debout', 'Standing Calf Raise Machine'],
      ['ABDUCTION DES HANCHES', 'Abduction des hanches', 'Hip Abductor Machine'], ['ADDUCTION DES HANCHES', 'Adduction des hanches', 'Hip Adductor Machine'],
      ['EXTENSION DES TRICEPS', 'Extension des triceps', 'Machine Triceps Extension'], ['FLEXION DES BICEPS', 'Flexion des biceps', 'Machine Biceps Curl'],
      ['ÉLÉVATION LATÉRALE', 'Élévation latérale', 'Machine Lateral Raise'], ['POUSSÉE DES HANCHES', 'Poussée des hanches', 'Hip Thrust Machine'],
    ]) {
      const read = readLabel([at(name, 100, 100)], types)!;
      expect([read.name, read.types[0]?.name]).toEqual([written, type]);
    }
    expect(readLabel([at('ABDUCTION', 100, 100), at('DES HANCHES', 100, 210)], types)!.name).toBe('Abduction des hanches');
  });

  it('never makes an English word of a French one', () => {
    for (const word of ['LATÉRALE', 'LATERALE', 'VERTICALE', 'HORIZONTALE', 'PECTORALE', 'ABDOMINALE', 'ABDUCTEUR', 'ADDUCTEURS', 'INVERSE', 'ASSISTÉE']) {
      expect(readLabel([at(word, 100, 100)], types)!.name.toUpperCase()).toBe(word);
    }
  });

  it('takes no warning for a name, in either language', () => {
    for (const text of [
      'AVERTISSEMENT', 'ATTENTION', 'MISE EN GARDE', 'STOP', 'START', 'ARRÊT', 'DÉPART', 'CHARGE MAXIMALE', 'CHARGE MAX. 200', 'POIDS MAXIMAL',
      'NE PAS UTILISER', 'Risque de blessure', 'MODÈLE 12', 'NO DE SÉRIE 1234', 'Lire les instructions', 'MAXIMUM LOAD',
    ]) {
      expect([text, readLabel([at(text, 100, 100, 120)], types)]).toEqual([text, null]);
      expect(readLabel([at(text, 100, 100, 120), at('LEG PRESS', 100, 260)], types)).toEqual(alone('LEG PRESS'));
    }
  });
});

describe('the muscles on a label', () => {
  it('are no part of the name when there is an exercise', () => {
    for (const muscle of ['PECS', 'TRICEPS', 'BACK', 'CHEST', 'QUADS / GLUTES', 'SHOULDERS, TRICEPS', 'LATS']) {
      for (const name of ['CHEST PRESS', 'SEATED ROW', 'INCLINE PRESS']) {
        for (const height of [60, 80, 110]) {
          expect(nameOf([name, 80], [muscle, height])).toBe(readLabel(label([name, 80]), types)!.name);
          expect(nameOf([muscle, height], [name, 80])).toBe(readLabel(label([name, 80]), types)!.name);
        }
      }
    }
  });

  it('are when the exercise needs them, or when there is nothing else', () => {
    expect(nameOf(['CHEST', 80], ['PRESS', 80])).toBe('Chest Press');
    expect(nameOf(['LEG', 80], ['EXTENSION', 80], ['QUADS', 80])).toBe('Leg Extension');
    expect(nameOf(['BACK', 80], ['EXTENSION', 80])).toBe('Back Extension');
    expect(nameOf(['ABDOMINAL', 80])).toBe('Abdominal');
    expect(nameOf(['STANDING', 80], ['CALF', 80])).toBe('Standing Calf');
  });
});
