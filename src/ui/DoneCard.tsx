import { StyleSheet, View } from 'react-native';
import { formatNumber } from '../view/numbers';
import type { DoneSet } from '../view/records';
import type { DoneExercise } from '../view/workout';
import { Press } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';
import { colours } from './theme';

interface DoneCardProps<S extends DoneSet> {
  exercise: Omit<DoneExercise, 'sets'> & { sets: S[] };
  onPress?(): void;
  /** Makes each line a button, in place of the card. */
  onSet?(set: S, number: number): void;
}

/** An exercise of a workout with a line for each set, and a trophy on records. */
export function DoneCard<S extends DoneSet>({ exercise, onPress, onSet }: DoneCardProps<S>) {
  const { title, type, muscles, sets } = exercise;
  const inside = (
    <>
      <Text kind="strong" size={19} lines={2}>{title}</Text>
      {type && <Text lines={2}>{type}</Text>}
      {muscles !== '' && <Text colour="quiet" lines={2}>{muscles}</Text>}
      <View style={styles.sets}>
        {sets.map((set, i) => (onSet
          ? <Press key={set.id} onPress={() => onSet(set, i + 1)} style={[styles.set, styles.button]}><Line set={set} number={i + 1} /></Press>
          : <View key={set.id} style={styles.set}><Line set={set} number={i + 1} /></View>))}
      </View>
    </>
  );
  // TalkBack finds no button inside another one.
  return onSet ? <View style={styles.card}>{inside}</View> : <Press onPress={onPress} disabled={!onPress} style={styles.card}>{inside}</Press>;
}

function Line({ set: { weight, load, unit, reps, seconds, record }, number }: { set: DoneSet; number: number }) {
  return (
    <>
      <Text colour="quiet" style={styles.number}>{number}</Text>
      <View accessible={record} accessibilityLabel={record ? 'Record' : undefined} style={styles.record}>
        {record && <Icon name="trophy" size={18} colour="gold" />}
      </View>
      {/* Without added weight, a body-weight exercise shows only its reps. */}
      {load ? <Text size={19} lines={2} style={[styles.amount, styles.load]}>{load}</Text> : weight > 0 ? <Amount value={formatNumber(weight)} unit={unit} /> : <View style={styles.amount} />}
      {seconds === null ? <Amount value={String(reps)} unit={reps === 1 ? 'rep' : 'reps'} /> : <Amount value={String(seconds)} unit="s" />}
    </>
  );
}

function Amount({ value, unit }: { value: string; unit: string }) {
  return <Text size={19} lines={1} style={styles.amount}>{value} <Text colour="quiet">{unit}</Text></Text>;
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, backgroundColor: colours.card, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 7 },
  sets: { marginTop: 7 },
  set: { minHeight: 38, flexDirection: 'row', alignItems: 'center', borderTopWidth: 1.5, borderTopColor: colours.line },
  button: { minHeight: 48 },
  number: { minWidth: 30 },
  record: { width: 28, alignItems: 'center' },
  load: { flex: 1.5 },
  amount: { flex: 1, textAlign: 'right' },
});
