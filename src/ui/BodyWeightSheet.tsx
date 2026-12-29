import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Unit } from '../core/types';
import { bodyWeightStart, saveBodyWeight } from '../view/bodyWeight';
import { formatNumber } from '../view/numbers';
import { useApp } from './app';
import { Button } from './Button';
import { useSave } from './save';
import { Sheet } from './Sheet';
import { Stepper } from './Stepper';
import { Text } from './Text';

interface BodyWeightSheetProps {
  open: boolean;
  onClose(): void;
  /** Gets the weight as text, such as "173.5 lb". */
  onSaved(weight: string): void;
  /** For one that could not be saved after the sheet was closed. */
  onFailedLate(weight: string): void;
}

export function BodyWeightSheet({ open, onClose, onSaved, onFailedLate }: BodyWeightSheetProps) {
  const app = useApp();
  const [weight, setWeight] = useState<{ value: number | null; unit: Unit } | 'unreadable' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { failed, save } = useSave(open, onClose);

  useEffect(() => {
    if (!open) return;
    let current = true;
    bodyWeightStart(app.store).then(
      (start) => { if (current) setWeight(start); },
      () => { if (current) setWeight('unreadable'); },
    );
    return () => { current = false; };
  }, [open, attempt, app]);
  useEffect(() => { if (!open) setWeight(null); }, [open]);

  // It waits for the last weight, or an empty number would show first.
  return (
    <Sheet title="My body weight" open={open && weight !== null} onClose={onClose}>
      {weight === 'unreadable' ? (
        <>
          <Text style={styles.failed}>Your last weight could not be read.</Text>
          <Button kind="main" text="Try again" onPress={() => setAttempt(attempt + 1)} />
        </>
      ) : weight && (
        <>
          <View style={styles.number}>
            <Stepper
              label="Weight" unit={weight.unit} value={weight.value} step={0.5} min={0}
              onChange={(value) => setWeight({ ...weight, value })}
            />
          </View>
          {failed && <Text style={styles.failed}>That was not saved. Try again.</Text>}
          <Button
            kind="main" text="Save" disabled={!weight.value}
            onPress={() => {
              const { value, unit } = weight;
              if (!value) return;
              const text = `${formatNumber(value)} ${unit}`;
              save({
                work: () => saveBodyWeight(app.store, { value, unit }, app.now(), app.timeZone),
                onSaved: () => onSaved(text), onFailedLate: () => onFailedLate(text),
              });
            }}
          />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  number: { flexDirection: 'row', marginHorizontal: -9, marginBottom: 10 },
  failed: { marginBottom: 14 },
});
