import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Unit } from '../core/types';
import { note } from '../device/trace';
import { bodyWeightStart, saveBodyWeight, weightIn } from '../view/bodyWeight';
import type { ShownWeight } from '../view/bodyWeight';
import { formatNumber } from '../view/numbers';
import { settings } from '../view/settings';
import { useApp } from './app';
import { Button } from './Button';
import { useSave } from './save';
import { Sheet } from './Sheet';
import { Stepper } from './Stepper';
import { Text } from './Text';
import { Units } from './Units';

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
  const [weight, setWeight] = useState<ShownWeight | 'unreadable' | null>(null);
  const [unitFailed, setUnitFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { failed, save } = useSave(open, onClose);

  useEffect(() => {
    if (!open) return;
    let current = true;
    note({ what: 'sheet', name: 'body weight', step: 'reads' });
    bodyWeightStart(app.store).then(
      (start) => {
        note({ what: 'sheet', name: 'body weight', step: 'was read' });
        if (current) setWeight(start);
      },
      () => {
        note({ what: 'sheet', name: 'body weight', step: 'was not read' });
        if (current) setWeight('unreadable');
      },
    );
    return () => { current = false; };
  }, [open, attempt, app]);
  useEffect(() => {
    if (open) return;
    setWeight(null);
    setUnitFailed(false);
  }, [open]);

  // Kept at once, for the next time, also when nothing is saved now.
  const chooseUnit = (unit: Unit) => {
    if (!weight || weight === 'unreadable') return;
    setWeight({ ...weight, unit });
    settings(app.store).set('bodyUnit', unit).then(() => setUnitFailed(false), () => setUnitFailed(true));
  };
  const value = weight && weight !== 'unreadable' ? weightIn(weight.last, weight.unit) : null;

  // It waits for the last weight, or an empty number would show first.
  return (
    <Sheet name="body weight" title="My body weight" open={open && weight !== null} onClose={onClose}>
      {weight === 'unreadable' ? (
        <>
          <Text style={styles.failed}>Your last weight could not be read.</Text>
          <Button kind="main" text="Try again" onPress={() => setAttempt(attempt + 1)} />
        </>
      ) : weight && (
        <>
          <View style={styles.units}><Units unit={weight.unit} onChoose={chooseUnit} /></View>
          <View style={styles.number}>
            <Stepper
              label="Weight" unit={weight.unit} value={value} step={0.5}
              onChange={(next) => setWeight({ ...weight, last: next === null ? null : { value: next, unit: weight.unit } })}
            />
          </View>
          {unitFailed && <Text style={styles.failed}>The unit was not kept for next time.</Text>}
          {failed && <Text style={styles.failed}>That was not saved. Try again.</Text>}
          <Button
            kind="main" text="Save" disabled={!value}
            onPress={() => {
              if (!value) return;
              const { unit } = weight;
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
  units: { alignItems: 'center', marginBottom: 4 },
  number: { flexDirection: 'row', marginHorizontal: -9, marginBottom: 10 },
  failed: { marginBottom: 14 },
});
