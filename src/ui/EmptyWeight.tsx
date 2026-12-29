import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ExerciseChanges, ExerciseSettings } from '../view/exerciseSettings';
import { formatNumber } from '../view/numbers';
import { Button } from './Button';
import { Sheet } from './Sheet';
import { Stepper } from './Stepper';
import { Text } from './Text';

interface EmptyWeightProps {
  title: string;
  settings: ExerciseSettings;
  open: boolean;
  onSave(changes: ExerciseChanges): void;
  onClose(): void;
}

/** Enters what is lifted with no plates on. The first time, it asks about the sets that are there already. */
export function EmptyWeight({ title, settings: { unit, emptyWeight, asksEarlier, kind }, open, onSave, onClose }: EmptyWeightProps) {
  const [value, setValue] = useState(emptyWeight);
  const [isAsking, setAsking] = useState(false);
  const weight = `${formatNumber(value)} ${unit}`;

  if (isAsking) {
    const answer = (earlierIncluded: boolean) => onSave({ emptyWeight: value, earlierIncluded });
    return (
      <Sheet title="Did your earlier weights include it?" subtitle={`${title}, ${weight} with no plates on`} open={open} onClose={onClose}>
        <View style={styles.answers}>
          <Button kind="main" text="Yes" onPress={() => answer(true)} />
          <Button kind="other" text="No, only the plates" onPress={() => answer(false)} />
        </View>
        <Text colour="quiet">With No, {weight} is added when your older sets are shown. The sets themselves do not change.</Text>
      </Sheet>
    );
  }
  return (
    <Sheet title="Weight with no plates on" subtitle={title} open={open} onClose={onClose}>
      <View style={styles.number}>
        <Stepper label="Weight" unit={unit} value={value} step={unit === 'lb' ? 5 : 2.5} min={0} onChange={(next) => setValue(next ?? 0)} />
      </View>
      <Button
        kind="main" text="Save" disabled={kind === 'barbell' && value === 0}
        onPress={() => (asksEarlier && value > 0 ? setAsking(true) : onSave({ emptyWeight: value }))}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  number: { flexDirection: 'row', marginHorizontal: -9, marginBottom: 10 },
  answers: { gap: 10, marginBottom: 14 },
});
