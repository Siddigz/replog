import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Muscle } from '../core/types';
import { changeExercise, deleteExercise } from '../view/ownExercise';
import { Refused } from '../view/refused';
import { useApp } from './app';
import { Button } from './Button';
import { Field } from './Field';
import { MusclePicker } from './MusclePicker';
import { useOnce } from './once';
import { Sheet } from './Sheet';
import { Text } from './Text';

interface OwnExerciseSheetProps {
  exerciseId: string;
  start: { name: string; muscles: Muscle[] };
  /** How many it has. */
  sets: number;
  open: boolean;
  onClose(): void;
  onSaved(): void;
  onDeleted(): void;
}

/** For an exercise that the owner added: its name, its main muscles and deleting it. */
export function OwnExerciseSheet({ exerciseId, start, sets, open, onClose, onSaved, onDeleted }: OwnExerciseSheetProps) {
  const app = useApp();
  const { failed, isBusy, clear, once } = useOnce();
  const [name, setName] = useState(start.name);
  const [muscles, setMuscles] = useState(start.muscles);
  const [refused, setRefused] = useState<string | null>(null);
  const [isDeleting, setDeleting] = useState(false);
  const close = () => { if (!isBusy()) onClose(); };
  const problem = refused ?? (failed ? 'That was not saved. Try again.' : null);

  const save = () => once(async () => {
    setRefused(null);
    try {
      // One from FitNotes can have no muscles yet, and still get another name.
      await changeExercise(app.store, exerciseId, { name, ...(muscles.length > 0 && { muscles }) });
      onSaved();
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      setRefused(error.message);
    }
  });
  const remove = () => once(async () => {
    await deleteExercise(app.store, exerciseId);
    onDeleted();
  });

  if (isDeleting) {
    return (
      <Sheet title={`Delete ${start.name}?`} open={open} onClose={close}>
        <Text>Its {sets === 1 ? 'set stays' : `${sets} sets stay`} in your workouts, but you can no longer see its history here.</Text>
        <View style={styles.answers}>
          {failed && <Text>That was not deleted. Try again.</Text>}
          <Button kind="main" text="Delete" onPress={remove} />
          <Button
            kind="other" text="Keep it"
            onPress={() => {
              clear();
              setDeleting(false);
            }}
          />
        </View>
        <Text colour="quiet">You can undo it right after, but not later.</Text>
      </Sheet>
    );
  }
  return (
    <Sheet title="Your exercise" subtitle={start.name} open={open} onClose={close}>
      <Field label="Name" value={name} onChange={setName} />
      <MusclePicker chosen={muscles} onChange={setMuscles} />
      {problem && <Text style={styles.problem}>{problem}</Text>}
      <View style={styles.answers}>
        <Button kind="main" text="Save" disabled={!name.trim() || (muscles.length === 0 && start.muscles.length > 0)} onPress={save} />
        <Button
          kind="other" text="Delete this exercise"
          onPress={() => {
            clear();
            if (sets > 0) setDeleting(true);
            else remove();
          }}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  problem: { marginTop: 14 },
  answers: { gap: 10, marginTop: 20, marginBottom: 14 },
});
