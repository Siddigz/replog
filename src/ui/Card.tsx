import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { Press } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';
import { colours } from './theme';

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** Rows in a card, with a line between them. */
export function RowCard({ children }: { children: ReactNode }) {
  // Each row draws the line above itself, and the card hides the first one.
  return <View style={[styles.card, styles.rows]}><View style={styles.hideLine}>{children}</View></View>;
}

interface RowProps {
  title: string;
  /** Small text under the title. */
  detail?: string;
  /** What is set now. */
  value?: string;
  /** In place of the value, such as a switch. */
  right?: ReactNode;
  /** Adds an arrow. */
  onPress?(): void;
  disabled?: boolean;
}

/** A line of settings, in a RowCard or a sheet. */
export function Row({ title, detail, value, right, onPress, disabled }: RowProps) {
  const inside = (
    <>
      <View style={styles.names}>
        <Text>{title}</Text>
        {detail && <Text size={15} colour="quiet">{detail}</Text>}
      </View>
      {value && <Text colour="quiet" lines={2} style={styles.value}>{value}</Text>}
      {right}
      {onPress && <View style={styles.arrow}><Icon name="forward" size={18} colour={value || detail ? 'quiet' : 'text'} /></View>}
    </>
  );
  return onPress ? <Press name="row" onPress={onPress} disabled={disabled} accessibilityState={{ disabled }} style={[styles.row, disabled && styles.disabled]}>{inside}</Press> : <View style={styles.row}>{inside}</View>;
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, backgroundColor: colours.card, paddingHorizontal: 16, paddingVertical: 13 },
  rows: { paddingHorizontal: 15, paddingVertical: 0, overflow: 'hidden' },
  hideLine: { marginTop: -1.5 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7, borderTopWidth: 1.5, borderTopColor: colours.line },
  disabled: { opacity: 0.45 },
  names: { flexGrow: 1, flexShrink: 1 },
  value: { maxWidth: '50%', textAlign: 'right' },
  arrow: { marginLeft: -8 },
});
