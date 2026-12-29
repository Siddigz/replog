import { StyleSheet, View } from 'react-native';
import { Thumb } from './Picture';
import { Text } from './Text';

/** The machine that a question on a sheet is about, with what was done on it last. */
export function MachineCard({ exerciseId, name, lines }: { exerciseId: string; name: string; lines: string[] }) {
  return (
    <View style={styles.card}>
      <Thumb exerciseId={exerciseId} width={110} height={100} />
      <View style={styles.names}>
        <Text kind="strong" size={19} lines={3}>{name}</Text>
        {lines.map((line) => <Text key={line} colour="quiet" lines={2}>{line}</Text>)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  names: { flex: 1, gap: 2 },
});
