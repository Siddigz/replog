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
  /** Makes the picture a button of its own, also beside the row's. */
  onPicture?(): void;
  onLongPress?(): void;
  /** What a swipe does, for TalkBack. */
  onNotNow?(): void;
}

const NOT_NOW = [{ name: 'notNow', label: 'Not now' }];

export function ExerciseRow({ exerciseId, title, lines, hint, large = lines.length > 1, right, control, onPress, onPicture, onLongPress, onNotNow }: ExerciseRowProps) {
  const size = { width: large ? 86 : 72, height: large ? 74 : 62 };
  const box = [styles.row, large ? styles.large : styles.small];
  const row = (
    <Press
      onPress={onPress} onLongPress={onLongPress}
      accessibilityActions={onNotNow && NOT_NOW} onAccessibilityAction={onNotNow && (({ nativeEvent }) => { if (nativeEvent.actionName === 'notNow') onNotNow(); })}
      style={[...box, control || onPicture ? styles.beside : styles.card, onPicture && styles.afterPicture]}
    >
      {!onPicture && <Thumb exerciseId={exerciseId} {...size} />}
      <View style={styles.names}>
        <Text kind="strong" size={large ? 19 : 18} lines={2}>{title}</Text>
        {lines.map((line, i) => <Text key={i} lines={3} colour={i === lines.length - 1 ? 'quiet' : 'text'}>{line}</Text>)}
        {hint !== undefined && <Text lines={2} colour="quiet">{hint}</Text>}
      </View>
      {right}
    </Press>
  );
  if (!control && !onPicture) return row;
  return (
    <View style={[styles.row, styles.card]}>
      {onPicture && <View style={box}><Thumb exerciseId={exerciseId} {...size} onPress={onPicture} label={`Show ${title}`} /></View>}
      {row}
      {control}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  card: { borderRadius: 16, backgroundColor: colours.card, paddingRight: 14 },
  beside: { flex: 1, paddingRight: 13 },
  // As high as the picture beside it, so that the whole row can be pressed.
  afterPicture: { alignSelf: 'stretch', paddingLeft: 13 },
  large: { gap: 14, paddingLeft: 9, paddingVertical: 9 },
  small: { gap: 13, paddingLeft: 8, paddingVertical: 8 },
  names: { flex: 1 },
});
