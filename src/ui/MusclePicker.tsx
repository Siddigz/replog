import { StyleSheet, View, useWindowDimensions } from 'react-native';
import type { Muscle } from '../core/types';
import { MUSCLES } from '../view/find';
import { capital } from '../view/names';
import { Body } from './Body';
import { Press } from './Button';
import { Text } from './Text';
import { EDGE, MAX_SCALE, colours } from './theme';

/** The least width of a button at normal text: that of the longest name. */
const COLUMN = 104;
const GAP = 8;

interface MusclePickerProps {
  chosen: readonly Muscle[];
  onChange(muscles: Muscle[]): void;
  /** `button` on a sheet. */
  colour?: 'card' | 'button';
  hasBody?: boolean;
  /** Leaves only the chosen ones, to take off again. */
  onlyChosen?: boolean;
}

/** The muscles, on the body and as buttons that are all in sight. Any number can be chosen. */
export function MusclePicker({ chosen, onChange, colour = 'button', hasBody = true, onlyChosen = false }: MusclePickerProps) {
  const { width, fontScale } = useWindowDimensions();
  const columns = Math.max(2, Math.floor((width - 2 * EDGE + GAP) / (COLUMN * Math.min(Math.max(fontScale, 1), MAX_SCALE))));
  const toggle = (muscle: Muscle) => onChange(chosen.includes(muscle) ? chosen.filter((one) => one !== muscle) : [...chosen, muscle]);
  return (
    <>
      {hasBody && (
        <View style={styles.body}>
          <Body height={148} colours={Object.fromEntries(chosen.map((muscle) => [muscle, colours.muscle]))} onPress={toggle} />
        </View>
      )}
      <View style={styles.buttons}>
        {(onlyChosen ? chosen : MUSCLES).map((muscle) => {
          const isChosen = chosen.includes(muscle);
          return (
            <Press
              key={muscle} onPress={() => toggle(muscle)} accessibilityState={{ selected: isChosen }}
              style={[styles.button, { width: `${100 / columns}%` }]}
            >
              <View style={[styles.drawn, { backgroundColor: isChosen ? colours.text : colours[colour] }]}>
                <Text kind="strong" size={15} lines={1} colour={isChosen ? 'background' : 'text'}>{capital(muscle)}</Text>
              </View>
            </Press>
          );
        })}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: 'center', marginBottom: 8 },
  // The space around what is drawn belongs to the buttons, so that each is 48 high and none overlap.
  buttons: { flexDirection: 'row', flexWrap: 'wrap', margin: -GAP / 2 },
  button: { minHeight: 48, padding: GAP / 2 },
  drawn: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
});
