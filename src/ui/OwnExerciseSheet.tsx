import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { repLogName } from '../core/names';
import type { Muscle } from '../core/types';
import type { SettingsOf } from '../view/exerciseSettings';
import { cleanName } from '../view/names';
import { deleteExercise, nameToOffer, saveNames } from '../view/ownExercise';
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
  start: { name: string; muscles: Muscle[]; machineName: string };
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

  const save = (typed = name) => once(async () => {
    onSaved(await saveNames(app.store, of, {
      name: typed,
      // An imported one can have no muscles yet, and still get another name.
      ...(own && muscles.length > 0 && { muscles }), ...(onMachine && machineName.trim() !== start.machineName && { machineName }),
    }));
  });
  const close = () => {
    if (isBusy()) return;
    // A name that was emptied stays as it was.
    const typed = cleanName(name) || start.name;
    const isChanged = typed !== start.name || (machineName.trim() !== '' && machineName.trim() !== start.machineName)
      || (muscles.length > 0 && muscles.join() !== start.muscles.join());
    // What could not be saved was said, so closing again leaves it.
    if (isChanged && !failed) save(typed);
    else onClose();
  };
  const typing = (set: (text: string) => void) => (text: string) => {
    clear();
    set(text);
  };
  // In grey it is the name that stays when it is emptied.
  const machineField = onMachine && <Field label="Name on the machine" value={machineName} onChange={typing(setMachineName)} placeholder={start.machineName || undefined} />;
  const label = onMachine ? 'Name of the exercise' : 'Name';
  const remove = () => once(async () => {
    await deleteExercise(app.store, exerciseId);
    onDeleted();
  });

  if (isDeleting) {
    return (
      <Sheet name="delete exercise" title={`Delete ${start.name}?`} open={open} onClose={close}>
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
    const original = repLogName(exerciseId);
    const isOffered = nameToOffer(exerciseId, name) !== null;
    return (
      <Sheet name="exercise name" title={onMachine ? 'Names' : 'Name of the exercise'} subtitle={onMachine ? undefined : start.name} open={open} onClose={close}>
        <Field label={label} value={name} onChange={typing(setName)} placeholder={original ?? undefined} />
        {original !== null && (
          // Its place stays, so that the sheet does not move while a name is typed.
          <View
            pointerEvents={isOffered ? 'auto' : 'none'} importantForAccessibility={isOffered ? 'auto' : 'no-hide-descendants'}
            style={[styles.offer, !isOffered && styles.hidden]}
          >
            <Button kind="small" text={`Use ${original}`} style={styles.use} onPress={() => typing(setName)(original)} />
          </View>
        )}
        {machineField}
        {problem}
        <View style={styles.answers}><Button kind="main" text="Save" onPress={() => save()} /></View>
      </Sheet>
    );
  }
  return (
    <Sheet name="own exercise" title="Your exercise" subtitle={start.name} open={open} onClose={close}>
      {/* Save too, or it could come under the second tap of a double one. */}
      <View {...still.catcher}>
        <Field label={label} value={name} onChange={typing(setName)} />
        {machineField}
        <Text size={15} colour="quiet" style={styles.muscles}>Main muscles</Text>
        <MusclePicker chosen={muscles} onChange={setMuscles} onMoved={still.hold} />
        {problem}
        <View style={styles.answers}>
          <Button kind="main" text="Save" disabled={!name.trim() || (muscles.length === 0 && start.muscles.length > 0)} onPress={() => save()} />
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
  // With room for the touch target of the button, which is larger than what is seen.
  offer: { alignItems: 'flex-start', paddingVertical: 5, marginTop: -9 },
  hidden: { opacity: 0 },
  use: { backgroundColor: colours.button },
  answers: { gap: 10, marginTop: 20, marginBottom: 14 },
});
