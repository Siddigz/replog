import { Children } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { titleSize } from '../view/numbers';
import { Press } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';
import { EDGE, MAX_SCALE } from './theme';

const BUTTON = 48;
const GAP = 8;
const ARROW = 26;

interface HeaderProps {
  title: string;
  onBack(): void;
  /** Makes the title a button, with an arrow. */
  onTitle?(): void;
  /** The round buttons at the right. */
  children?: ReactNode;
}

/** The top of a screen. */
export function Header({ title, onBack, onTitle, children }: HeaderProps) {
  const { width, fontScale } = useWindowDimensions();
  const room = width - 2 * EDGE - 20 - GAP - Children.count(children) * (BUTTON + GAP) - (onTitle ? ARROW : 0);
  const { size, lines } = titleSize(title, room / Math.min(Math.max(fontScale, 1), MAX_SCALE));
  // Two lines are closer than in other titles, to stay about as tall as the buttons.
  const text = <Text kind="title" size={size} lines={lines} style={[styles.text, lines > 1 && styles.two]}>{title}</Text>;
  return (
    <View style={styles.header}>
      <Press name="back" onPress={onBack} accessibilityLabel="Back" style={styles.back}><Icon name="back" size={28} /></Press>
      {onTitle
        ? <Press name="down" onPress={onTitle} accessibilityLabel={`${title}, change`} style={[styles.title, styles.button]}>{text}<Icon name="down" size={20} /></Press>
        : <View accessible accessibilityRole="header" style={styles.title}>{text}</View>}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { minHeight: BUTTON, flexDirection: 'row', alignItems: 'center', gap: GAP },
  // The arrow is close to the edge, and the area to press is larger.
  back: { width: 48, height: 48, marginLeft: -18, marginRight: -10, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1 },
  text: { flexShrink: 1 },
  two: { lineHeight: 27, marginVertical: -3 },
  button: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6 },
});
