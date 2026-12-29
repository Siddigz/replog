import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Unit } from '../core/types';
import { bodyWeightStart, saveBodyWeight } from '../view/bodyWeight';
import { formatNumber } from '../view/numbers';
import { useApp } from './app';
import { Button } from './Button';
import { Sheet } from './Sheet';
import { Stepper } from './Stepper';
import { Text } from './Text';

interface BodyWeightSheetProps {
  open: boolean;
  onClose(): void;
  /** Gets the weight as text, such as "173.5 lb". */
  onSaved(weight: string): void;
}

export function BodyWeightSheet({ open, onClose, onSaved }: BodyWeightSheetProps) {
  const app = useApp();
  const [weight, setWeight] = useState<{ value: number | null; unit: Unit } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let closed = false;
    setFailed(false);
    bodyWeightStart(app.store).then(
      (start) => { if (!closed) setWeight(start); },
      () => { if (!closed) setWeight({ value: null, unit: 'lb' }); },
    );
    return () => {
      closed = true;
      setWeight(null);
    };
  }, [open, app]);

  const { value = null, unit = 'lb' } = weight ?? {};
  const save = () => {
    if (!value) return;
    saveBodyWeight(app.store, { value, unit }, app.now(), app.timeZone).then(() => {
      onClose();
      onSaved(`${formatNumber(value)} ${unit}`);
    }, () => setFailed(true));
  };

  // It waits for the last weight, or an empty number would show first.
  return (
    <Sheet title="My body weight" open={open && weight !== null} onClose={onClose}>
      <View style={styles.number}>
        <Stepper
          label="Weight" unit={unit} value={value} step={0.5} min={0}
          onChange={(next) => setWeight({ value: next, unit })}
        />
      </View>
      {failed && <Text style={styles.failed}>That was not saved. Try again.</Text>}
      <Button kind="main" text="Save" disabled={!value} onPress={save} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  number: { flexDirection: 'row', marginHorizontal: -9, marginBottom: 10 },
  failed: { marginBottom: 14 },
});
