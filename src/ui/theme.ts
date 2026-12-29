// The colours and typefaces. Plain data, so that src/view can use the names.
export const colours = {
  background: '#1B2027',
  card: '#272E37',
  button: '#36404B',
  line: '#36404B',
  body: '#4A5662',
  text: '#E3E7EB',
  quiet: '#A3AEB9',
  red: '#B4433F',
  onRed: '#FBF0EE',
  muscle: '#CF5650',
  blue: '#47719F',
  gold: '#C39A45',
  darkGold: '#94722B',
  green: '#4F8767',
  purple: '#7A5E99',
  steel: '#7B8793',
  darkSteel: '#5D6873',
};

export type Colour = keyof typeof colours;

/** Laid over a screen behind a sheet. */
export const SHADE = '#0D1013CC';

/** Behind selected text. The label above a large number has to show through it. */
export const SELECTION = '#7B879366';

export const fonts = {
  text: 'Barlow-Medium',
  strong: 'Barlow-SemiBold',
  title: 'BarlowCondensed-Bold',
};

/** The space between the edge of the phone and what is on a screen or a sheet. */
export const EDGE = 20;

/** Text follows the size chosen in Android up to this. */
export const MAX_SCALE = 1.3;
