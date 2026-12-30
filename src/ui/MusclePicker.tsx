import { StyleSheet, View } from 'react-native';
import type { Muscle } from '../core/types';
import { MUSCLES, toggled } from '../view/find';
import { capital } from '../view/names';
import { Body } from './Body';
import { Choices } from './Choices';
import { colours } from './theme';

interface MusclePickerProps {
  chosen: readonly Muscle[];
  /** Gets how to change them, so that two quick taps both count. */
  onChange(change: (muscles: Muscle[]) => Muscle[]): void;
  /** `button` on a sheet. */
  colour?: 'card' | 'button';
  hasBody?: boolean;
  /** Leaves only the chosen ones, to take off again. */
  onlyChosen?: boolean;
}

/** The muscles, on the body and as buttons that are all in sight. Any number can be chosen. */
export function MusclePicker({ chosen, onChange, colour, hasBody = true, onlyChosen = false }: MusclePickerProps) {
  const toggle = (muscle: Muscle) => onChange((muscles) => toggled(muscles, muscle));
  return (
    <>
      {hasBody && (
        <View style={styles.body}>
          <Body height={148} colours={Object.fromEntries(chosen.map((muscle) => [muscle, colours.muscle]))} onPress={toggle} />
        </View>
      )}
      <Choices
        colour={colour} options={(onlyChosen ? chosen : MUSCLES).map((muscle) => ({ key: muscle, text: capital(muscle) }))}
        chosen={chosen} onChoose={toggle}
      />
    </>
  );
}

const styles = StyleSheet.create({ body: { alignItems: 'center', marginBottom: 8 } });
