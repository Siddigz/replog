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

interface EarlierWeightsProps {
  name: string;
  /** With its unit. */
  weight: string;
  open: boolean;
  failed?: boolean;
  onAnswer(included: boolean): void;
  onClose(): void;
}

/** Whether the sets that are there already include what the machine weighs with no plates on. */
export function EarlierWeights({ name, weight, open, failed, onAnswer, onClose }: EarlierWeightsProps) {
  return (
    <Sheet name="earlier weights" title="Did your earlier weights include it?" subtitle={`${name}, ${weight} with no plates on`} open={open} onClose={onClose}>
      {failed && <Text style={styles.failed}>That was not saved. Try again.</Text>}
      <View style={styles.answers}>
        <Button kind="main" text="Yes" onPress={() => onAnswer(true)} />
        <Button kind="other" text="No, only the plates" onPress={() => onAnswer(false)} />
      </View>
      <Text colour="quiet">With No, {weight} is added to your older sets. You can undo it right after.</Text>
    </Sheet>
  );
}

/** Enters what is lifted with no plates on, which for an EZ bar is the bar. The first time, it asks about the sets that are there already. */
export function EmptyWeight({ title, settings: { unit, emptyWeight, asksEarlier, canSetBar }, open, onSave, onClose }: EmptyWeightProps) {
  const [value, setValue] = useState(emptyWeight);
  const [isAsking, setAsking] = useState(false);
  const weight = `${formatNumber(value)} ${unit}`;

  if (isAsking) {
    return (
      <EarlierWeights
        name={title} weight={weight} open={open} onClose={onClose}
        onAnswer={(earlierIncluded) => onSave({ emptyWeight: value, earlierIncluded })}
      />
    );
  }
  return (
    <Sheet name="empty weight" title={canSetBar ? 'Weight of the bar' : 'Weight with no plates on'} subtitle={title} open={open} onClose={onClose}>
      <View style={styles.number}>
        <Stepper label="Weight" unit={unit} value={value} step={(unit === 'lb' ? 5 : 2.5) / (canSetBar ? 5 : 1)} min={0} onChange={(next) => setValue(next ?? 0)} />
      </View>
      <Button
        kind="main" text="Save" disabled={canSetBar && value === 0}
        onPress={() => (asksEarlier && value > 0 ? setAsking(true) : onSave({ emptyWeight: value }))}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  number: { flexDirection: 'row', marginHorizontal: -9, marginBottom: 10 },
  failed: { marginBottom: 14 },
  answers: { gap: 10, marginBottom: 14 },
});
