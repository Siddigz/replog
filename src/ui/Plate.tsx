import { StyleSheet, View, useWindowDimensions } from 'react-native';
import type { Group } from '../core/groups';
import { GROUP_COLOURS, discRoom, discSize } from '../view/plates';
import { Press } from './Button';
import { Text } from './Text';
import { colours } from './theme';

/** A gym plate with the days a group has rested, larger for longer. Null means never trained. Five fill a row. */
export function Plate({ group, days, onPress }: { group: Group; days: number | null; onPress(): void }) {
  const { width, fontScale } = useWindowDimensions();
  const size = Math.floor(discSize(days) * discRoom(width, fontScale));
  const colour = colours[GROUP_COLOURS[group]];
  const rested = days === null ? 'not trained yet' : days === 1 ? '1 day rested' : `${days} days rested`;
  return (
    <Press onPress={onPress} accessibilityLabel={`${group}, ${rested}`} style={styles.plate}>
      <View style={styles.place}>
        <View style={[styles.disc, { width: size, height: size, borderRadius: size / 2, backgroundColor: colour }]}>
          <View style={[styles.ring, { borderRadius: size / 2 }]} />
          <Text kind="title" size={Math.round(size * 0.44)} colour="onRed" lines={1}>{days ?? '–'}</Text>
        </View>
      </View>
      <Text kind="strong" lines={1}>{group}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  plate: { flexGrow: 1, alignItems: 'center', gap: 5 },
  place: { height: 62, justifyContent: 'center' },
  disc: { alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', inset: 5, borderWidth: 2, borderColor: '#FFFFFF33' },
});
