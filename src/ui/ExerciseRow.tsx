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
  /** One more line, as quiet as the last one. */
  hint?: string;
  /** Larger also with one line. */
  large?: boolean;
  right?: ReactNode;
  /** Something else to press, such as a Tick. It is beside the row's own button, since TalkBack finds nothing inside one. */
  control?: ReactNode;
  onPress(): void;
  onLongPress?(): void;
  /** What a swipe does, for TalkBack. */
  onNotNow?(): void;
}

const NOT_NOW = [{ name: 'notNow', label: 'Not now' }];

export function ExerciseRow({ exerciseId, title, lines, hint, large = lines.length > 1, right, control, onPress, onLongPress, onNotNow }: ExerciseRowProps) {
  const row = (
    <Press
      onPress={onPress} onLongPress={onLongPress}
      accessibilityActions={onNotNow && NOT_NOW} onAccessibilityAction={onNotNow && (({ nativeEvent }) => { if (nativeEvent.actionName === 'notNow') onNotNow(); })}
      style={[styles.row, large ? styles.large : styles.small, control ? styles.beside : styles.card]}
    >
      <Thumb exerciseId={exerciseId} width={large ? 86 : 72} height={large ? 74 : 62} />
      <View style={styles.names}>
        <Text kind="strong" size={large ? 19 : 18} lines={2}>{title}</Text>
        {lines.map((line, i) => <Text key={i} lines={3} colour={i === lines.length - 1 ? 'quiet' : 'text'}>{line}</Text>)}
        {hint !== undefined && <Text lines={2} colour="quiet">{hint}</Text>}
      </View>
      {right}
    </Press>
  );
  return control ? <View style={[styles.row, styles.card]}>{row}{control}</View> : row;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  card: { borderRadius: 16, backgroundColor: colours.card, paddingRight: 14 },
  beside: { flex: 1, paddingRight: 13 },
  large: { gap: 14, paddingLeft: 9, paddingVertical: 9 },
  small: { gap: 13, paddingLeft: 8, paddingVertical: 8 },
  names: { flex: 1 },
});
