import { StyleSheet, View } from 'react-native';
import type { Unit } from '../core/types';
import { Press } from './Button';
import { Text } from './Text';
import { colours } from './theme';

/** lb and kg to choose from, on a sheet. */
export function Units({ unit, onChoose }: { unit: Unit; onChoose(unit: Unit): void }) {
  return (
    <View style={styles.units}>
      {(['lb', 'kg'] as const).map((one) => (
        <Press
          key={one} accessibilityState={{ selected: one === unit }} style={[styles.unit, one === unit && styles.chosen]}
          onPress={() => { if (one !== unit) onChoose(one); }}
        >
          <Text kind="strong" colour={one === unit ? 'background' : 'text'}>{one}</Text>
        </Press>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  units: { flexDirection: 'row', gap: 6 },
  unit: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colours.button },
  chosen: { backgroundColor: colours.text },
});
