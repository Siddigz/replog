import { StyleSheet, View } from 'react-native';
import type { Muscle } from '../core/types';
import { MUSCLES } from '../view/find';
import { capital } from '../view/names';
import { Body } from './Body';
import { Chips } from './Chips';
import { Text } from './Text';
import { colours } from './theme';

/** The main muscles of an exercise, on a sheet. */
export function MusclePicker({ chosen, onChange }: { chosen: Muscle[]; onChange(muscles: Muscle[]): void }) {
  const toggle = (muscle: Muscle) => onChange(chosen.includes(muscle) ? chosen.filter((one) => one !== muscle) : [...chosen, muscle]);
  return (
    <>
      <Text size={15} colour="quiet" style={styles.label}>Main muscles</Text>
      <View style={styles.body}>
        <Body height={190} colours={Object.fromEntries(chosen.map((muscle) => [muscle, colours.muscle]))} onPress={toggle} />
      </View>
      <Chips colour="button" options={MUSCLES.map((muscle) => ({ key: muscle, text: capital(muscle) }))} chosen={chosen} onChoose={toggle} />
    </>
  );
}

const styles = StyleSheet.create({
  label: { marginTop: 16, marginBottom: 6 },
  body: { alignItems: 'center', marginBottom: 12 },
});
