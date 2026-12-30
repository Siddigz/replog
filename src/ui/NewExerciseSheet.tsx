import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import type { Kind, Muscle } from '../core/types';
import { usesMachines } from '../data/store';
import { addExercise } from '../view/exerciseSettings';
import type { MuscleGroup } from '../view/muscleGroups';
import { KINDS } from '../view/names';
import { useApp } from './app';
import { Button } from './Button';
import { Choices } from './Choices';
import { Field } from './Field';
import { MusclePicker } from './MusclePicker';
import { useSave } from './save';
import { Sheet } from './Sheet';
import { Text } from './Text';

interface NewExerciseSheetProps {
  /** What was typed in the search, the muscles that were chosen, and the group to choose them from. */
  start: { name: string; muscles: Muscle[]; group?: MuscleGroup | null };
  gymId: string | null;
  /** For a type of machine, which has fewer kinds. */
  isType?: boolean;
  open: boolean;
  onClose(): void;
  onAdded(exercise: { id: string; name: string }): void;
  onFailedLate(name: string): void;
}

export function NewExerciseSheet({ start, gymId, isType = false, open, onClose, onAdded, onFailedLate }: NewExerciseSheetProps) {
  const app = useApp();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind | null>(null);
  const [muscles, setMuscles] = useState<Muscle[]>([]);
  const { failed, save } = useSave(open, onClose);
  useEffect(() => {
    if (!open) return;
    setName(start.name);
    setKind(null);
    setMuscles(start.muscles);
  }, [open]);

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
    <Sheet title={isType ? 'Add a type of machine' : 'Add an exercise'} open={open} onClose={onClose}>
      <Field label="Name" value={name} onChange={setName} focus={open && !start.name} />
      <Text size={15} colour="quiet" style={styles.label}>Kind</Text>
      <Choices options={isType ? KINDS.filter(({ key }) => usesMachines(key)) : KINDS} chosen={kind ? [kind] : []} onChoose={(key) => setKind(key)} />
      <Text size={15} colour="quiet" style={styles.muscles}>Main muscles</Text>
      <MusclePicker chosen={muscles} onChange={setMuscles} start={start.group} />
      {failed && <Text style={styles.failed}>That was not saved. Try again.</Text>}
      {!isReady && <Text colour="quiet" style={styles.failed}>It needs a name, a kind and at least one muscle.</Text>}
      <Button kind="main" text="Save" disabled={!isReady} style={styles.save} onPress={press} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: 10 },
  muscles: { marginTop: 16, marginBottom: 10 },
  failed: { marginTop: 14 },
  save: { marginTop: 18 },
});
