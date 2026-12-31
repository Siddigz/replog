import { StyleSheet, View } from 'react-native';
import type { Unit } from '../core/types';
import { markedRow } from '../view/exercise';
import type { Bests } from '../view/exercise';
import { formatNumber } from '../view/numbers';
import { Sheet } from './Sheet';
import { Text } from './Text';
import { colours } from './theme';

const TITLES: Record<Bests['kind'], string> = {
  weight: 'Your best at each rep', reps: 'Your most reps', seconds: 'Your longest holds',
};

interface BestsSheetProps {
  bests: Bests;
  unit: Unit;
  /** The exercise or machine. */
  name: string;
  /** The reps in the box, whose line stands out. */
  reps: number | null;
  open: boolean;
  onClose(): void;
}

export function BestsSheet({ bests, unit, name, reps, open, onClose }: BestsSheetProps) {
  const marked = markedRow(bests, reps);
  // No line touches the one that stands out.
  const line = (i: number) => [styles.row, i > 0 && i !== marked && i - 1 !== marked && styles.line, i === marked && styles.marked];
  return (
    <Sheet name="bests" title={TITLES[bests.kind]} subtitle={name} open={open} onClose={onClose}>
      <View style={styles.rows}>
        {bests.kind === 'weight' ? bests.rows.map((row, i) => (
          <View key={row.reps} accessible style={line(i)}>
            <Amount value={String(row.reps)} unit={row.reps === 1 ? 'rep' : 'reps'} />
            {row.load ? <Text size={19} lines={2} colour={row.own ? 'text' : 'quiet'} style={[styles.cell, styles.load]}>{row.load}</Text> : row.weight > 0
              ? <Amount value={formatNumber(row.weight)} unit={unit} quiet={!row.own} centre />
              : <Text colour="quiet" lines={1} style={[styles.cell, styles.centre]}>No weight</Text>}
            <Text colour="quiet" lines={1} style={[styles.cell, styles.date]}>{row.date}</Text>
          </View>
        )) : bests.rows.map((row, i) => (
          <View key={row.amount} accessible style={line(i)}>
            <Amount value={String(row.amount)} unit={bests.kind === 'seconds' ? 's' : row.amount === 1 ? 'rep' : 'reps'} />
            <Text colour="quiet" lines={1} style={[styles.cell, styles.date]}>{row.date}</Text>
          </View>
        ))}
        {bests.rows.length === 0 && <Text colour="quiet" style={styles.none}>Nothing yet. Log a set and it shows here.</Text>}
      </View>
    </Sheet>
  );
}

function Amount({ value, unit, quiet, centre }: { value: string; unit: string; quiet?: boolean; centre?: boolean }) {
  return (
    <Text size={19} lines={1} colour={quiet ? 'quiet' : 'text'} style={[styles.cell, centre && styles.centre]}>
      {value} <Text colour="quiet">{unit}</Text>
    </Text>
  );
}

const styles = StyleSheet.create({
  rows: { marginTop: -6, marginHorizontal: -10 },
  row: { minHeight: 42, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, borderTopWidth: 1.5, borderTopColor: 'transparent' },
  line: { borderTopColor: colours.line },
  marked: { borderRadius: 10, borderTopWidth: 0, backgroundColor: colours.button },
  cell: { flex: 1 },
  load: { flex: 1.4, textAlign: 'center' },
  centre: { textAlign: 'center' },
  date: { textAlign: 'right' },
  none: { paddingHorizontal: 10, paddingVertical: 8 },
});
