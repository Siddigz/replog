import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Muscle } from '../core/types';
import { changeExercise, deleteExercise } from '../view/ownExercise';
import { useApp } from './app';
import { Button } from './Button';
import { Field } from './Field';
import { MusclePicker } from './MusclePicker';
import { useOnce } from './once';
import { Sheet } from './Sheet';
import { useStill } from './still';
import { Text } from './Text';

interface OwnExerciseSheetProps {
  exerciseId: string;
  start: { name: string; muscles: Muscle[] };
  /** Added by the owner. One that came with RepLog has only its name to change. */
  own: boolean;
  /** What RepLog calls it, if it was renamed. */
  repLogName: string | null;
  /** How many it has. */
  sets: number;
  open: boolean;
  onClose(): void;
  onSaved(): void;
  onDeleted(): void;
}

/** The name of an exercise, and for one that the owner added its main muscles and deleting it. */
export function OwnExerciseSheet({ exerciseId, start, own, repLogName, sets, open, onClose, onSaved, onDeleted }: OwnExerciseSheetProps) {
  const app = useApp();
  const { failed, refusal, isBusy, clear, once } = useOnce();
  const [name, setName] = useState(start.name);
  const still = useStill();
  const [muscles, setMuscles] = useState(start.muscles);
  const [isDeleting, setDeleting] = useState(false);
  const close = () => { if (!isBusy()) onClose(); };

  const save = () => once(async () => {
    // One from FitNotes can have no muscles yet, and still get another name.
    await changeExercise(app.store, exerciseId, { name, ...(own && muscles.length > 0 && { muscles }) });
    onSaved();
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
  const problem = failed && <Text style={styles.problem}>{refusal ?? 'That was not saved. Try again.'}</Text>;
  if (!own) {
    return (
      <Sheet title="Name of the exercise" subtitle={start.name} open={open} onClose={close}>
        <Field label="Name" value={name} onChange={setName} />
        {repLogName !== null && <Text size={15} colour="quiet">RepLog calls it {repLogName}. Save it empty to go back to that.</Text>}
        {problem}
        <View style={styles.answers}><Button kind="main" text="Save" onPress={save} /></View>
      </Sheet>
    );
  }
  return (
    <Sheet title="Your exercise" subtitle={start.name} open={open} onClose={close}>
      {/* Save too, or it could come under the second tap of a double one. */}
      <View {...still.catcher}>
        <Field label="Name" value={name} onChange={setName} />
        <Text size={15} colour="quiet" style={styles.muscles}>Main muscles</Text>
        <MusclePicker chosen={muscles} onChange={setMuscles} onMoved={still.hold} />
        {problem}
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
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  muscles: { marginBottom: 10 },
  problem: { marginTop: 14 },
  answers: { gap: 10, marginTop: 20, marginBottom: 14 },
});
