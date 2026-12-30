import { StyleSheet, View } from 'react-native';
import type { LayoutRectangle } from 'react-native';
import type { SetRow, TodaySet } from '../view/exercise';
import { Press } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';
import { colours } from './theme';

interface SetTableProps {
  rows: SetRow[];
  onPress(set: TodaySet, number: number): void;
  /** Makes "Last time" a button to the times before it. */
  onEarlier?(): void;
  onLayout(table: LayoutRectangle): void;
  /** Where a line is in the table. */
  onLine(index: number, line: LayoutRectangle): void;
}

/** At large text a long weight takes two lines, with the reps on the second. */
const together = (text: string): string => text.replaceAll(' ', '\u00a0').replace('\u00a0×', ' ×');

/** Last time beside today, with a line for each set. Tapping one of today opens it. */
export function SetTable({ rows, onPress, onEarlier, onLayout, onLine }: SetTableProps) {
  return (
    <View onLayout={(event) => onLayout(event.nativeEvent.layout)}>
      <View style={styles.head}>
        <Text size={15} colour="quiet" style={styles.number}>Set</Text>
        {onEarlier ? (
          <Press onPress={onEarlier} hitSlop={{ top: 14, bottom: 8 }} accessibilityLabel="Earlier workouts with this" style={[styles.cell, styles.earlier]}>
            <Text size={15} colour="quiet">Last time</Text>
            <Icon name="forward" size={15} colour="quiet" />
          </Press>
        ) : <Text size={15} colour="quiet" style={styles.cell}>Last time</Text>}
        <Text size={15} colour="quiet" style={styles.cell}>Today</Text>
      </View>
      {rows.map(({ last, today, hint }, i) => (
        <Press
          key={i} disabled={!today} hitSlop={{ top: 8, bottom: 8 }} style={styles.row}
          onLayout={(event) => onLine(i, event.nativeEvent.layout)}
          onPress={() => { if (today) onPress(today, i + 1); }}
          accessibilityLabel={[
            `Set ${i + 1}`, last && `last time ${last}`, today && `today ${today.text}`, today?.record && 'record', hint,
          ].filter(Boolean).join(', ')}
        >
          <Text colour="quiet" style={styles.number}>{i + 1}</Text>
          <Text colour="quiet" lines={2} style={styles.cell}>{last ? together(last) : (rows.length === 1 ? 'First time' : '')}</Text>
          <View style={[styles.cell, styles.today]}>
            {today ? <Text kind="strong" lines={2} style={styles.text}>{together(today.text)}</Text> : hint && <Text colour="gold" lines={2} style={styles.text}>{hint}</Text>}
            {today?.record && <Icon name="trophy" size={17} colour="gold" />}
          </View>
        </Press>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', minHeight: 27 },
  earlier: { minHeight: 27, paddingBottom: 7, flexDirection: 'row', alignItems: 'center', gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 31, paddingVertical: 2, borderTopWidth: 1.5, borderTopColor: colours.line },
  number: { width: 44 },
  cell: { flex: 1 },
  text: { flexShrink: 1 },
  today: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
