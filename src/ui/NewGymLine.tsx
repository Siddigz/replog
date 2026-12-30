import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { isNewPlace, saveNoGym } from '../view/arrival';
import { useApp } from './app';
import { IconButton, Press } from './Button';
import { Icon } from './Icon';
import { useLive } from './live';
import { NewGymSheet } from './NewGymSheet';
import { Text } from './Text';
import type { Message } from './Toast';

/** Asks once for each place whether a workout was started at a gym that is not saved, when the location happened to be read there. */
export function NewGymLine({ workoutId, onMessage }: { workoutId: string; onMessage(message: Message): void }) {
  const app = useApp();
  const { value: isNew } = useLive(() => isNewPlace(app.store, workoutId, app.unknown?.at ?? null), workoutId);
  const [isOpen, setOpen] = useState(false);
  const answered = () => {
    app.unknown = null;
    app.changes.notify();
  };
  const refuse = () => {
    // When that fails, it is asked again another time.
    if (app.unknown) saveNoGym(app.db, app.unknown.place).catch(() => {});
    answered();
  };
  return (
    <>
      {isNew && (
        <View style={styles.line}>
          <Press onPress={() => setOpen(true)} style={styles.question}>
            <Text>New gym here?</Text>
            <Icon name="forward" size={18} colour="quiet" />
          </Press>
          <IconButton icon="close" label="Not a new gym" onPress={refuse} />
        </View>
      )}
      <NewGymSheet
        open={isOpen} isHere onClose={() => setOpen(false)} onAdded={answered}
        onFailedLate={(name) => onMessage({ text: `${name} was not saved. Try again.` })}
        onPlace={(text) => onMessage({ text })}
      />
    </>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: -12, marginBottom: 14 },
  question: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6 },
});
