import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Reviewed } from '../view/review';
import { Press } from './Button';
import { Icon } from './Icon';
import { KindThumb, Thumb } from './Picture';
import { Text } from './Text';
import { colours } from './theme';

const SIZE = { width: 58, height: 50 };

/** An exercise of the file, with what it becomes. */
export const ReviewRow = memo(function ReviewRow({ row, onPress }: { row: Reviewed; onPress(row: Reviewed): void }) {
  const { title, text, detail, notKept, help, pictured, isOpen, state } = row;
  return (
    <Press onPress={() => onPress(row)} style={styles.row}>
      {pictured === null ? <View style={[SIZE, styles.none]} />
        : 'kind' in pictured ? <KindThumb kind={pictured.kind} {...SIZE} /> : <Thumb exerciseId={pictured.exerciseId} {...SIZE} />}
      <View style={styles.names}>
        <Text kind="strong" size={17} lines={2}>{title}</Text>
        {text !== '' && <Text size={15} lines={2}>{text}</Text>}
        <Text size={14} colour="quiet" lines={4}>{detail}</Text>
        {help && <Text size={14} colour="gold" lines={4}>{help}</Text>}
        {notKept && <Text size={14} colour="gold" lines={3}>{notKept}</Text>}
      </View>
      {isOpen ? <Text kind="strong" size={15} colour="gold">Check</Text> : state === 'imported' && <Icon name="tick" size={22} colour="quiet" />}
    </Press>
  );
});

const styles = StyleSheet.create({
  row: {
    minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8, padding: 8, paddingRight: 14,
    borderRadius: 16, backgroundColor: colours.card,
  },
  none: { borderRadius: 12, backgroundColor: colours.background },
  names: { flex: 1 },
});
