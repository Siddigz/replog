import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import type { PressableProps, StyleProp, TextLayoutEvent, ViewStyle } from 'react-native';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import { Text } from './Text';
import { colours } from './theme';
import type { Colour, fonts } from './theme';

/** Anything that can be pressed. It dims while it is held. */
export function Press({ style, ...props }: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) {
  return <Pressable accessibilityRole="button" {...props} style={({ pressed }) => [style, pressed && { opacity: 0.65 }]} />;
}

interface Kind { ink: Colour; size?: number; font?: keyof typeof fonts; icon?: number; box: ViewStyle }

const kinds = {
  /** The one thing to do on a screen: Start workout, and Log set, which is less tall. */
  go: { ink: 'onRed', size: 42, font: 'title', box: { minHeight: 100, borderRadius: 18, backgroundColor: colours.red } },
  log: { ink: 'onRed', size: 42, font: 'title', box: { minHeight: 92, borderRadius: 18, backgroundColor: colours.red } },
  /** The main choice in a sheet, and the other one. */
  main: { ink: 'onRed', size: 19, box: { minHeight: 62, borderRadius: 16, backgroundColor: colours.red } },
  other: { ink: 'text', size: 19, box: { minHeight: 62, borderRadius: 16, backgroundColor: colours.button } },
  add: { ink: 'onRed', icon: 22, box: { minHeight: 52, borderRadius: 14, backgroundColor: colours.red } },
  tool: { ink: 'text', icon: 20, box: { minHeight: 54, borderRadius: 14, paddingHorizontal: 8, backgroundColor: colours.card } },
  /** Looks like the search box that it leads to. */
  find: {
    ink: 'text', icon: 22,
    box: { minHeight: 52, borderRadius: 14, borderWidth: 2, borderColor: colours.line, justifyContent: 'flex-start', gap: 10 },
  },
  pill: { ink: 'text', box: { minHeight: 48, borderRadius: 24, paddingHorizontal: 20, backgroundColor: colours.card } },
  small: { ink: 'text', box: { minHeight: 38, borderRadius: 19, paddingVertical: 4, backgroundColor: colours.card } },
  outline: { ink: 'text', box: { minHeight: 48, borderRadius: 24, borderWidth: 2, borderColor: colours.steel } },
} satisfies Record<string, Kind>;

const closesKeyboard = new Set<keyof typeof kinds>(['go', 'log', 'main']);

interface ButtonProps {
  text: string;
  kind: keyof typeof kinds;
  onPress(): void;
  icon?: IconName;
  disabled?: boolean;
  /** For its place among other things, such as `flex: 1`. */
  style?: StyleProp<ViewStyle>;
}

export function Button({ text, kind, onPress, icon, disabled, style }: ButtonProps) {
  const { ink, size, font, icon: iconSize, box }: Kind = kinds[kind];
  const { fontScale } = useWindowDimensions();
  const press = () => {
    // An emptied number field shows its number again before it is saved.
    if (closesKeyboard.has(kind)) Keyboard.dismiss();
    onPress();
  };
  return (
    <Press
      onPress={press} disabled={disabled} accessibilityState={{ disabled }} hitSlop={kind === 'small' ? 5 : undefined}
      style={[styles.button, box, disabled && styles.disabled, style]}
    >
      {icon && <Icon name={icon} size={iconSize} colour={ink} />}
      <Label key={`${text} ${fontScale}`} snug={icon !== undefined} kind={font} size={size} colour={ink}>{text}</Label>
    </Press>
  );
}

interface LabelProps { children: string; snug: boolean; kind?: keyof typeof fonts; size?: number; colour: Colour }

/** Android makes text of two lines as wide as it can be. `snug` makes it as wide as its words, to keep an icon beside them. */
function Label({ children, snug, kind = 'strong', size, colour }: LabelProps) {
  const [width, setWidth] = useState<number>();
  const fit = ({ nativeEvent: { lines } }: TextLayoutEvent) => {
    if (snug && width === undefined && lines.length > 1) setWidth(Math.ceil(Math.max(...lines.map((line) => line.width))) + 1);
  };
  return (
    <Text kind={kind} size={size} colour={colour} lines={2} onTextLayout={fit} style={[styles.text, { width }]}>{children}</Text>
  );
}

interface IconButtonProps {
  icon: IconName;
  /** Read out by TalkBack. */
  label: string;
  onPress(): void;
  /** `button` on a card or a sheet. */
  colour?: 'card' | 'button';
}

export function IconButton({ icon, label, onPress, colour = 'card' }: IconButtonProps) {
  return (
    <Press onPress={onPress} accessibilityLabel={label} style={[styles.round, { backgroundColor: colours[colour] }]}>
      <Icon name={icon} />
    </Press>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 6 },
  text: { flexShrink: 1, textAlign: 'center' },
  disabled: { opacity: 0.45 },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
