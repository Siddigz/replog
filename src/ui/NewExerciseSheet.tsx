import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Kind, Muscle } from '../core/types';
import { addExercise } from '../view/exerciseSettings';
import { MUSCLES } from '../view/find';
import { KINDS, capital } from '../view/names';
import { useApp } from './app';
import { Body } from './Body';
import { Button } from './Button';
import { Chips } from './Chips';
import { Field } from './Field';
import { useSave } from './save';
import { Sheet } from './Sheet';
import { Text } from './Text';
import { colours } from './theme';

interface NewExerciseSheetProps {
  /** What was typed in the search, and the muscle that was chosen. */
  start: { name: string; muscle: Muscle | null };
  gymId: string | null;
  open: boolean;
  onClose(): void;
  onAdded(exercise: { id: string; name: string }): void;
  onFailedLate(name: string): void;
}

export function NewExerciseSheet({ start, gymId, open, onClose, onAdded, onFailedLate }: NewExerciseSheetProps) {
  const app = useApp();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind | null>(null);
  const [muscles, setMuscles] = useState<Muscle[]>([]);
  const { failed, save } = useSave(open, onClose);
  useEffect(() => {
    if (!open) return;
    setName(start.name);
    setKind(null);
    setMuscles(start.muscle ? [start.muscle] : []);
  }, [open]);

  const toggle = (muscle: Muscle) => setMuscles((chosen) => (
    chosen.includes(muscle) ? chosen.filter((one) => one !== muscle) : [...chosen, muscle]));
  const wanted = name.trim();
  const isReady = wanted !== '' && kind !== null && muscles.length > 0;
  const press = () => {
    if (!isReady) return;
    let id = '';
    save({
      work: async () => { id = await addExercise(app.store, { name: wanted, kind, muscles }, gymId); },
      onSaved: () => onAdded({ id, name: wanted }), onFailedLate: () => onFailedLate(wanted),
    });
  };

  return (
    <Sheet title="Add an exercise" open={open} onClose={onClose}>
      <Field label="Name" value={name} onChange={setName} focus={open && !start.name} />
      <Text size={15} colour="quiet" style={styles.label}>Kind</Text>
      <Chips colour="button" options={KINDS} chosen={kind} onChoose={(key) => setKind(key)} />
      <Text size={15} colour="quiet" style={[styles.label, styles.next]}>Main muscles</Text>
      <View style={styles.body}>
        <Body height={190} colours={Object.fromEntries(muscles.map((muscle) => [muscle, colours.muscle]))} onPress={toggle} />
      </View>
      <Chips
        colour="button" options={MUSCLES.map((muscle) => ({ key: muscle, text: capital(muscle) }))} chosen={muscles} onChoose={toggle}
      />
      {failed && <Text style={styles.failed}>That was not saved. Try again.</Text>}
      {!isReady && <Text colour="quiet" style={styles.failed}>It needs a name, a kind and at least one muscle.</Text>}
      <Button kind="main" text="Save" disabled={!isReady} style={styles.save} onPress={press} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: 6 },
  next: { marginTop: 16 },
  body: { alignItems: 'center', marginBottom: 12 },
  failed: { marginTop: 14 },
  save: { marginTop: 18 },
});
