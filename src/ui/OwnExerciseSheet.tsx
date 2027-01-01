import { useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { repLogName } from '../core/names';
import type { Muscle } from '../core/types';
import type { SettingsOf } from '../view/exerciseSettings';
import type { Names } from '../view/ownExercise';
import { deleteExercise, greyName, nameToOffer, namesToSave, saveNames } from '../view/ownExercise';
import { useApp } from './app';
import { Button } from './Button';
import { Field } from './Field';
import { MusclePicker } from './MusclePicker';
import { useOnce } from './once';
import { Sheet } from './Sheet';
import { useStill } from './still';
import { Text } from './Text';
import { colours } from './theme';

interface OwnExerciseSheetProps {
  of: SettingsOf;
  start: Names;
  /** Added by the owner. One that came with RepLog has only its name to change. */
  own: boolean;
  /** With the name on its machine. */
  onMachine: boolean;
  /** How many it has. */
  sets: number;
  open: boolean;
  onClose(): void;
  /** With the machine, which its name can have added. */
  onSaved(machineId: string | null): void;
  onDeleted(): void;
}

/**
 * The name of an exercise and the one on its machine, and for an exercise that the owner added its main muscles and deleting
 * it. Closing it saves too, as in the other settings.
 */
export function OwnExerciseSheet({ of, start, own, onMachine, sets, open, onClose, onSaved, onDeleted }: OwnExerciseSheetProps) {
  const { exerciseId } = of;
  const app = useApp();
  const { failed, refusal, isBusy, clear, once } = useOnce();
  const [name, setName] = useState(start.name);
  const [machineName, setMachineName] = useState(start.machineName);
  const still = useStill();
  const [muscles, setMuscles] = useState(start.muscles);
  const [isDeleting, setDeleting] = useState(false);

  const save = () => {
    const changes = namesToSave(exerciseId, start, { name, muscles, machineName });
    if (!changes) return onClose();
    once(async () => onSaved(await saveNames(app.store, of, changes)));
  };
  const close = () => {
    if (isBusy()) return;
    Keyboard.dismiss();
    // What could not be saved was said, so closing again leaves it.
    if (failed) onClose();
    else save();
  };
  const keep = () => {
    if (isBusy()) return;
    clear();
    setDeleting(false);
  };
  /** What was said of the last try is not about this one. Without it, what is under it moves up. */
  const changing = <T,>(set: (value: T) => void) => (value: T) => {
    if (failed) still.hold();
    clear();
    set(value);
  };
  // In grey it is the name that stays when it is emptied.
  const machineField = onMachine && <Field label="Name on the machine" value={machineName} onChange={changing(setMachineName)} placeholder={start.machineName || undefined} />;
  const label = onMachine ? 'Name of the exercise' : 'Name';
  const remove = () => once(async () => {
    await deleteExercise(app.store, exerciseId);
    onDeleted();
  });

  if (isDeleting) {
    return (
      <Sheet name="delete exercise" title={`Delete ${start.name}?`} open={open} onClose={keep}>
        <Text>Its {sets === 1 ? 'set stays' : `${sets} sets stay`} in your workouts, but you can no longer see its history here.</Text>
        <View style={styles.answers}>
          {failed && <Text>That was not deleted. Try again.</Text>}
          <Button kind="main" text="Delete" onPress={remove} />
          <Button kind="other" text="Keep it" onPress={keep} />
        </View>
        <Text colour="quiet">You can undo it right after, but not later.</Text>
      </Sheet>
    );
  }
  const problem = failed && <Text style={styles.problem}>{refusal ?? 'That was not saved. Try again.'}</Text>;
  if (!own) {
    const original = repLogName(exerciseId);
    const isOffered = nameToOffer(exerciseId, name) !== null;
    return (
      <Sheet name="exercise name" title={onMachine ? 'Names' : 'Name of the exercise'} subtitle={onMachine ? undefined : start.name} open={open} onClose={close} atStart={failed}>
        <Field label={label} value={name} onChange={changing(setName)} placeholder={greyName(exerciseId, start.name)} />
        {problem}
        {original !== null && (
          // Its place stays, so that the sheet does not move while a name is typed.
          <View
            pointerEvents={isOffered ? 'auto' : 'none'} importantForAccessibility={isOffered ? 'auto' : 'no-hide-descendants'}
            style={[styles.offer, !isOffered && styles.hidden]}
          >
            <Button kind="small" text={`Use ${original}`} style={styles.use} onPress={() => changing(setName)(original)} />
          </View>
        )}
        {machineField}
        <View style={styles.answers}><Button kind="main" text="Save" onPress={save} /></View>
      </Sheet>
    );
  }
  return (
    <Sheet name="own exercise" title="Your exercise" subtitle={start.name} open={open} onClose={close} atStart={failed}>
      {/* Save too, or it could come under the second tap of a double one. */}
      <View {...still.catcher}>
        <Field label={label} value={name} onChange={changing(setName)} placeholder={greyName(exerciseId, start.name)} />
        {problem}
        {machineField}
        <Text size={15} colour="quiet" style={styles.muscles}>Main muscles</Text>
        <MusclePicker chosen={muscles} onChange={changing(setMuscles)} onMoved={still.hold} />
        <View style={styles.answers}>
          <Button kind="main" text="Save" disabled={muscles.length === 0 && start.muscles.length > 0} onPress={save} />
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
  // Right under the name, which is what can be refused.
  problem: { marginTop: -6, marginBottom: 14 },
  // With room for the touch target of the button, which is larger than what is seen.
  offer: { alignItems: 'flex-start', paddingVertical: 5, marginTop: -9 },
  hidden: { opacity: 0 },
  use: { backgroundColor: colours.button },
  answers: { gap: 10, marginTop: 20, marginBottom: 14 },
});
