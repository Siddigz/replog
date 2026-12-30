import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Muscle } from '../core/types';
import { useApp } from '../ui/app';
import { Body } from '../ui/Body';
import { Button } from '../ui/Button';
import { Chips } from '../ui/Chips';
import { useDone } from '../ui/done';
import { ExerciseRow } from '../ui/ExerciseRow';
import { useGo } from '../ui/go';
import { Header } from '../ui/Header';
import { useKeyboardOpen } from '../ui/keyboard';
import { useLive } from '../ui/live';
import { NewExerciseSheet } from '../ui/NewExerciseSheet';
import { readProblem } from '../ui/Problem';
import { Screen } from '../ui/Screen';
import { Search } from '../ui/Search';
import { Sheet } from '../ui/Sheet';
import { Failure, Start } from '../ui/Start';
import { Switch } from '../ui/Switch';
import { Heading, Text } from '../ui/Text';
import { colours } from '../ui/theme';
import { Toast } from '../ui/Toast';
import type { Message } from '../ui/Toast';
import { MUSCLES, find, nothingText, readPlace, searchKey } from '../view/find';
import type { Found } from '../view/find';
import { noGymText } from '../view/gyms';
import { startWorkout } from '../view/home';
import { agoText, capital } from '../view/names';
import { currentWorkout } from '../view/openWorkout';

type Target = Pick<Found, 'exerciseId' | 'machineId' | 'title' | 'detail'>;
type Item = { heading: string } | Found;

const exerciseAt = ({ exerciseId, machineId }: Target, workoutId: string) => (
  { pathname: '/exercise/[id]', params: { id: exerciseId, workoutId, ...(machineId !== null && { machineId }) } } as const);

export default function FindScreen() {
  const app = useApp();
  const go = useGo();
  const router = useRouter();
  const [text, setText] = useState('');
  const [muscle, setMuscle] = useState<Muscle | null>(null);
  const [onlyHere, setOnlyHere] = useState(true);
  const live = useLive(async () => {
    const { gym, hasGyms } = await readPlace(app.store);
    const query = { text, muscle, onlyHere, gymId: gym?.id ?? null };
    return { gym, hasGyms, query, results: await find(app.store, query, app.now(), app.timeZone) };
  }, JSON.stringify([text, muscle, onlyHere]));
  const [sheet, setSheet] = useState<'new' | 'start' | null>(null);
  // This stays while its sheet closes.
  const [target, setTarget] = useState<Target | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  useDone(setMessage);
  const isTyping = useKeyboardOpen();

  const { value, error } = live;
  if (!value) return error ? <Failure error={error} onRetry={live.reload} /> : <Start />;

  // The words go with the results on screen, which can be of a moment ago.
  const { gym, hasGyms, query, results } = value;
  const { main, little, elsewhere } = results;
  const isSearch = searchKey(query.text) !== '';
  const nothing = nothingText(query, query.onlyHere ? gym?.name ?? null : null, results);
  const isEmpty = main.length + little.length + elsewhere.length === 0;
  const items: Item[] = [
    ...main,
    ...(little.length > 0 ? [{ heading: `Also a little ${query.muscle}` }, ...little] : []),
    ...(elsewhere.length > 0 ? [{ heading: 'Not at this gym yet' }, ...elsewhere] : []),
  ];

  const failed = () => setMessage({ text: 'That did not work. Try again.' });
  const close = () => setSheet(null);
  const choose = (chosen: Muscle) => setMuscle(chosen === muscle ? null : chosen);
  const open = (chosen: Target) => {
    // Looking at an exercise never starts a workout, so without one this asks first.
    currentWorkout(app.store, app.now()).then((workout) => {
      if (workout) return go(exerciseAt(chosen, workout.id));
      setTarget(chosen);
      setSheet('start');
    }).catch(failed);
  };
  const start = () => {
    close();
    if (!target) return;
    go(async () => exerciseAt(target, await startWorkout(app.store, app.now(), app.timeZone))).catch(failed);
  };

  return (
    <>
      <Screen
        problem={readProblem(live)}
        rows={{
          data: items,
          keyExtractor: (item) => ('heading' in item ? item.heading : `${item.exerciseId} ${item.machineId}`),
          renderItem: ({ item }) => ('heading' in item ? <View style={styles.next}><Heading>{item.heading}</Heading></View> : (
            <View style={styles.row}>
              <ExerciseRow
                exerciseId={item.exerciseId} title={item.title} lines={[item.detail]} onPress={() => open(item)}
                right={item.daysAgo !== null && <Text colour="quiet" lines={2} style={styles.ago}>{agoText(item.daysAgo, '')}</Text>}
              />
            </View>
          )),
          ListFooterComponent: (
            <View style={styles.end}>
              {isEmpty && isSearch && query.muscle && <Button kind="other" text="Search every muscle" onPress={() => setMuscle(null)} />}
              {isEmpty && !isSearch && query.onlyHere && gym && (
                <Button kind="main" text="Show what other gyms have" onPress={() => setOnlyHere(false)} />
              )}
              <Button
                kind={isEmpty && isSearch ? 'main' : 'tool'} icon="plus"
                text={isEmpty && isSearch ? `Add “${query.text.trim()}”` : 'Add an exercise'} onPress={() => setSheet('new')}
              />
            </View>
          ),
        }}
      >
        <Header title="Find an exercise" onBack={() => router.back()} />
        <View style={styles.search}><Search value={text} onChange={setText} placeholder="Exercise or machine name" /></View>
        {/* While searching, the results need the room. */}
        {!isTyping && !searchKey(text) && (
          <View style={styles.body}><Body height={270} colours={muscle ? { [muscle]: colours.muscle } : {}} onPress={choose} /></View>
        )}
        <Chips options={MUSCLES.map((one) => ({ key: one, text: capital(one) }))} chosen={muscle} onChoose={choose} />
        <View style={styles.heading}>
          <View style={styles.title}>
            <Heading>{query.muscle ? `Mostly ${query.muscle}` : isSearch ? (main.length + little.length > 0 ? 'Found' : 'Nothing found') : 'All exercises'}</Heading>
          </View>
          {gym && (
            <>
              <Text kind="strong" lines={2} style={styles.only}>Only at {gym.name}</Text>
              <Switch label={`Only at ${gym.name}`} on={onlyHere} onChange={setOnlyHere} />
            </>
          )}
        </View>
        {nothing && <Text colour="quiet" style={styles.nothing}>{nothing}</Text>}
        {!gym && <Text colour="quiet" style={styles.nothing}>{noGymText(hasGyms, 'see only what it has')}</Text>}
      </Screen>

      <NewExerciseSheet
        start={{ name: text.trim(), muscle }} gymId={gym?.id ?? null} open={sheet === 'new'} onClose={close}
        onAdded={({ id, name }) => open({ exerciseId: id, machineId: null, title: name, detail: '' })}
        onFailedLate={(name) => setMessage({ text: `${name} was not saved. Try again.` })}
      />
      <Sheet title={target?.title ?? ''} subtitle={target?.detail || undefined} open={sheet === 'start'} onClose={close}>
        <Button kind="main" text="Start workout" onPress={start} />
        <Text colour="quiet" style={styles.explain}>No workout is going on. Start one to log this.</Text>
      </Sheet>
      {/* It would not be seen under a sheet, so it waits. */}
      <Toast message={sheet ? null : message} onDone={() => setMessage(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', marginTop: 12, marginBottom: 18 },
  body: { alignItems: 'center', marginBottom: 14 },
  heading: { minHeight: 48, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 10 },
  title: { flex: 1 },
  only: { maxWidth: '50%', textAlign: 'right' },
  nothing: { marginBottom: 12 },
  next: { marginTop: 20, marginBottom: 10 },
  row: { marginBottom: 8 },
  ago: { maxWidth: 92, textAlign: 'right' },
  end: { gap: 8, marginTop: 8 },
  explain: { marginTop: 14 },
});
