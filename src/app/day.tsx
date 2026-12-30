import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApp } from '../ui/app';
import { DoneCard } from '../ui/DoneCard';
import { EditSetSheet } from '../ui/EditSetSheet';
import { Header } from '../ui/Header';
import { useLive } from '../ui/live';
import { useOnce } from '../ui/once';
import { readProblem } from '../ui/Problem';
import { Screen } from '../ui/Screen';
import { Failure, Start } from '../ui/Start';
import { Text } from '../ui/Text';
import { Toast } from '../ui/Toast';
import type { Message } from '../ui/Toast';
import type { TodaySet } from '../view/exercise';
import { deletePastSet, editPastSet, readDay, undoPastDelete } from '../view/past';
import type { PastExercise } from '../view/past';

interface Edited { workoutId: string; set: TodaySet; number: number; exercise: PastExercise }

/** An earlier day: where, how long, and each exercise with its sets, which can be corrected. */
export default function DayScreen() {
  const { date, workoutId } = useLocalSearchParams<{ date: string; workoutId?: string }>();
  const app = useApp();
  const router = useRouter();
  const live = useLive(() => readDay(app.store, { date, workoutId }, app.now(), app.timeZone));
  const [isEditing, setIsEditing] = useState(false);
  // This stays while the sheet closes.
  const [edited, setEdited] = useState<Edited | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const { once } = useOnce();

  const { value: day, error } = live;
  if (!day) return error ? <Failure error={error} onRetry={live.reload} /> : <Start />;

  const say = (text: string) => setMessage({ text });
  const notWorked = () => say('That did not work. Try again.');
  const close = () => setIsEditing(false);
  const remove = () => once(async () => {
    if (!edited) return;
    close();
    const { set: { id }, number } = edited;
    try {
      // It is gone already after a second tap.
      if (await deletePastSet(app.store, id) !== 'done') return;
      setMessage({ text: `Set ${number} deleted`, onUndo: () => { undoPastDelete(app.store, id).catch(notWorked); } });
    } catch {
      notWorked();
    }
  });

  return (
    <>
      <Screen problem={readProblem(live)}>
        <Header title={day.title} onBack={() => router.back()} />
        <Text colour="quiet">{day.workouts.length === 0 ? 'No workout on this day.' : 'Tap a set to correct it.'}</Text>
        {day.workouts.map(({ id, place, minutes, exercises }) => (
          <View key={id} style={styles.workout}>
            <View>
              <Text colour="quiet" lines={2}>{place}</Text>
              {minutes !== null && <Text kind="title" size={50} fit style={styles.minutes}>{minutes} min</Text>}
            </View>
            {exercises.map((exercise) => (
              <DoneCard
                key={`${exercise.exerciseId} ${exercise.machineId}`} exercise={exercise}
                onSet={(set, number) => {
                  setEdited({ workoutId: id, set, number, exercise });
                  setIsEditing(true);
                }}
              />
            ))}
          </View>
        ))}
      </Screen>

      {edited && (
        <EditSetSheet
          set={edited.set} number={edited.number} name={edited.exercise.title} setup={edited.exercise.setup} open={isEditing} onClose={close}
          onSave={async (amounts) => {
            const result = await editPastSet(app.store, { workoutId: edited.workoutId, setId: edited.set.id, ...amounts });
            if (result === 'gone') say(`Set ${edited.number} was already deleted.`);
          }}
          onDelete={remove} onFailedLate={() => say(`Set ${edited.number} was not changed. Try again.`)}
        />
      )}
      {/* It would not be seen under a sheet, so it waits. */}
      <Toast message={isEditing ? null : message} onDone={() => setMessage(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  workout: { gap: 8, marginTop: 18 },
  minutes: { marginVertical: -6 },
});
