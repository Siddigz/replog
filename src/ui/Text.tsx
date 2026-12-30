import type { ReactNode } from 'react';
import { Text as NativeText } from 'react-native';
import type { StyleProp, TextProps as NativeTextProps, TextStyle } from 'react-native';
import { MAX_SCALE, colours, fonts } from './theme';
import type { Colour } from './theme';

interface TextProps {
  children: ReactNode;
  size?: number;
  /** `strong` for names and buttons, `title` for titles and large numbers. */
  kind?: keyof typeof fonts;
  colour?: Colour;
  /** Cuts longer text off with "...". */
  lines?: number;
  /** Makes the text smaller when one line does not fit. */
  fit?: boolean;
  onTextLayout?: NativeTextProps['onTextLayout'];
  style?: StyleProp<TextStyle>;
}

export function Text({ children, size = 16, kind = 'text', colour = 'text', lines, fit, onTextLayout, style }: TextProps) {
  return (
    <NativeText
      maxFontSizeMultiplier={MAX_SCALE} onTextLayout={onTextLayout}
      numberOfLines={fit ? 1 : lines} adjustsFontSizeToFit={fit} minimumFontScale={0.4}
      style={[{
        fontFamily: fonts[kind], fontSize: size, lineHeight: Math.round(size * 1.3),
        color: colours[colour], includeFontPadding: false,
      }, kind === 'title' && title(size), lines !== undefined && lines > 1 && ROOM_FOR_DOTS, style]}
    >
      {children}
    </NativeText>
  );
}

// Android cuts the tail off a "g" when the lines of a title are as close as in the design, so the space is taken
// back from around the title instead.
const title = (size: number): TextStyle => ({ lineHeight: Math.round(size * 1.2), marginVertical: size * -0.07 });

// Android puts the "..." after a second line a little too far to the right.
const ROOM_FOR_DOTS: TextStyle = { paddingRight: 4 };

/** The title of a part of a screen. One line takes as much room as its size, as in the design. */
export function Heading({ children, size = 26, lines = 2 }: { children: string; size?: number; lines?: number }) {
  return (
    <NativeText
      accessibilityRole="header"
      maxFontSizeMultiplier={MAX_SCALE}
      numberOfLines={lines}
      style={[{
        flexShrink: 1, fontFamily: fonts.title, fontSize: size, color: colours.text, includeFontPadding: false,
      }, title(size), { marginVertical: size * -0.1 }]}
    >
      {children}
    </NativeText>
  );
}
