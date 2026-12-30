import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useApp } from '../ui/app';
import { Press } from '../ui/Button';
import { useGo } from '../ui/go';
import { Header } from '../ui/Header';
import { useLive } from '../ui/live';
import { readProblem } from '../ui/Problem';
import { Screen } from '../ui/Screen';
import { Failure, Start } from '../ui/Start';
import { Text } from '../ui/Text';
import { colours } from '../ui/theme';
import { readPast } from '../view/past';

/** More than fill the screen, so that the next part is there before the end is reached. */
const PART = 30;

/** Every earlier workout, or those with one exercise. */
export default function WorkoutsScreen() {
  const { exerciseId, machineId = null } = useLocalSearchParams<{ exerciseId?: string; machineId?: string }>();
  const app = useApp();
  const router = useRouter();
  const go = useGo();
  const [limit, setLimit] = useState(PART);
  const live = useLive(
    () => readPast(app.store, { limit, of: exerciseId === undefined ? undefined : { exerciseId, machineId } }, app.now(), app.timeZone),
    String(limit));

  const { value, error } = live;
  if (!value) return error ? <Failure error={error} onRetry={live.reload} /> : <Start />;
  const { title, rows, hasMore } = value;

  return (
    <Screen
      problem={readProblem(live)}
      rows={{
        data: rows,
        keyExtractor: ({ workoutId }) => workoutId,
        // From what is shown, so that reaching the end again while more is read asks for nothing.
        onEndReached: () => { if (hasMore) setLimit(rows.length + PART); },
        renderItem: ({ item: { workoutId, date, title: day, place, what } }) => (
          <Press onPress={() => { void go({ pathname: '/day', params: { date, workoutId } }); }} style={styles.row}>
            <Text kind="strong" size={19} lines={1}>{day}</Text>
            <Text lines={2}>{place}</Text>
            <Text colour="quiet" lines={2} style={styles.what}>{what}</Text>
          </Press>
        ),
      }}
    >
      <Header title={title} onBack={() => router.back()} />
      <Text colour="quiet" style={styles.hint}>
        {rows.length === 0 ? 'No earlier workouts yet. They show here once they have ended.' : exerciseId === undefined ? 'Newest first' : 'Earlier workouts, newest first'}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hint: { marginBottom: 14 },
  row: { marginBottom: 8, borderRadius: 16, backgroundColor: colours.card, paddingHorizontal: 16, paddingVertical: 12, gap: 1 },
  // Or the last dot is cut off at the largest text.
  what: { paddingRight: 10 },
});
