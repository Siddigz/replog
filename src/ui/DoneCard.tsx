import { StyleSheet, View } from 'react-native';
import { formatNumber } from '../view/numbers';
import type { DoneExercise } from '../view/workout';
import { Press } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';
import { colours } from './theme';

/** An exercise of this workout with a line for each set, and a trophy on records. */
export function DoneCard({ exercise, onPress }: { exercise: DoneExercise; onPress?(): void }) {
  const { title, type, muscles, sets } = exercise;
  return (
    <Press onPress={onPress} disabled={!onPress} style={styles.card}>
      <Text kind="strong" size={19} lines={2}>{title}</Text>
      {type && <Text lines={2}>{type}</Text>}
      {muscles !== '' && <Text colour="quiet" lines={2}>{muscles}</Text>}
      <View style={styles.sets}>
        {sets.map(({ id, weight, load, unit, reps, seconds, record }, i) => (
          <View key={id} style={styles.set}>
            <Text colour="quiet" style={styles.number}>{i + 1}</Text>
            <View accessible={record} accessibilityLabel={record ? 'Record' : undefined} style={styles.record}>
              {record && <Icon name="trophy" size={18} colour="gold" />}
            </View>
            {/* Without added weight, a body-weight exercise shows only its reps. */}
            {load ? <Text size={19} lines={2} style={[styles.amount, styles.load]}>{load}</Text> : weight > 0 ? <Amount value={formatNumber(weight)} unit={unit} /> : <View style={styles.amount} />}
            {seconds === null ? <Amount value={String(reps)} unit={reps === 1 ? 'rep' : 'reps'} /> : <Amount value={String(seconds)} unit="s" />}
          </View>
        ))}
      </View>
    </Press>
  );
}

function Amount({ value, unit }: { value: string; unit: string }) {
  return <Text size={19} lines={1} style={styles.amount}>{value} <Text colour="quiet">{unit}</Text></Text>;
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, backgroundColor: colours.card, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 7 },
  sets: { marginTop: 7 },
  set: { minHeight: 38, flexDirection: 'row', alignItems: 'center', borderTopWidth: 1.5, borderTopColor: colours.line },
  number: { minWidth: 30 },
  record: { width: 28, alignItems: 'center' },
  load: { flex: 1.5 },
  amount: { flex: 1, textAlign: 'right' },
});
