import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Press } from './Button';
import { Thumb } from './Picture';
import { Text } from './Text';
import { colours } from './theme';

interface ExerciseRowProps {
  exerciseId: string;
  title: string;
  /** Under the title, the last one quieter. With two or more, the row is larger. */
  lines: string[];
  right?: ReactNode;
  onPress(): void;
  onLongPress?(): void;
}

export function ExerciseRow({ exerciseId, title, lines, right, onPress, onLongPress }: ExerciseRowProps) {
  const large = lines.length > 1;
  return (
    <Press onPress={onPress} onLongPress={onLongPress} style={[styles.row, large ? styles.large : styles.small]}>
      <Thumb exerciseId={exerciseId} width={large ? 86 : 72} height={large ? 74 : 62} />
      <View style={styles.names}>
        <Text kind="strong" size={large ? 19 : 18} lines={2}>{title}</Text>
        {lines.map((line, i) => <Text key={i} lines={1} colour={i === lines.length - 1 ? 'quiet' : 'text'}>{line}</Text>)}
      </View>
      {right}
    </Press>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, backgroundColor: colours.card, paddingRight: 14 },
  large: { gap: 14, paddingLeft: 9, paddingVertical: 9 },
  small: { gap: 13, paddingLeft: 8, paddingVertical: 8 },
  names: { flex: 1 },
});
