import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { DEFAULT_STEP } from '../core/setup';
import type { Setup } from '../core/setup';
import type { TodaySet } from '../view/exercise';
import type { Side } from '../view/help';
import { Button } from './Button';
import { LoadStepper } from './LoadStepper';
import { useSave } from './save';
import { Sheet } from './Sheet';
import { Stepper } from './Stepper';
import { Text } from './Text';

export interface Amounts { weight: number; reps: number | null; seconds: number | null }

interface EditSetSheetProps {
  /** Stays given while the sheet closes. */
  set: TodaySet;
  number: number;
  name: string;
  setup: Setup;
  open: boolean;
  onSave(amounts: Amounts): Promise<unknown>;
  onDelete(): void;
  onFailedLate(): void;
  onClose(): void;
}

export function EditSetSheet({ set, number, name, setup, open, onSave, onDelete, onFailedLate, onClose }: EditSetSheetProps) {
  const [amounts, setAmounts] = useState<Amounts>(set);
  const [side, setSide] = useState<Side>('added');
  const { failed, save } = useSave(open, onClose);
  // Not when the set changes under it, or what was typed would be lost.
  useEffect(() => {
    if (!open) return;
    setAmounts(set);
    setSide(set.sides?.start ?? 'added');
  }, [open, set.id]);

  const { weight, reps, seconds } = amounts;
  const step = set.unit === setup.unit ? setup.step : DEFAULT_STEP[set.unit];
  const { sides } = set;
  return (
    <Sheet name="edit set" title={`Set ${number}`} subtitle={name} open={open} onClose={onClose}>
      <View style={styles.numbers}>
        {seconds === null ? (
          <>
            {sides ? (
              <LoadStepper
                side={side} weight={weight} unit={set.unit} step={step} start={set.least}
                onSide={(chosen) => {
                  setSide(chosen);
                  setAmounts({ ...amounts, weight: chosen === sides.start ? set.weight : sides.other.weight });
                }}
                onChange={(value) => setAmounts({ ...amounts, weight: value })}
              />
            ) : (
              <Stepper
                label="Weight" unit={set.unit} value={weight} start={set.least} step={step}
                onChange={(value) => setAmounts({ ...amounts, weight: value ?? 0 })}
              />
            )}
            <Stepper label="Reps" value={reps} step={1} onChange={(value) => setAmounts({ ...amounts, reps: value })} />
          </>
        ) : <Stepper label="Seconds" value={seconds} step={5} onChange={(value) => setAmounts({ ...amounts, seconds: value })} />}
      </View>
      {failed && <Text style={styles.failed}>That was not saved. Try again.</Text>}
      <View style={styles.buttons}>
        <Button
          kind="main" text="Save" disabled={!(seconds ?? reps)}
          onPress={() => save({ work: () => onSave({ weight, reps, seconds }), onFailedLate })}
        />
        <Button kind="other" text="Delete set" onPress={onDelete} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  numbers: { flexDirection: 'row', gap: 10, marginHorizontal: -9, marginBottom: 10 },
  failed: { marginBottom: 14 },
  buttons: { gap: 10 },
});
