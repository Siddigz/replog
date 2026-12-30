import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useApp } from '../ui/app';
import { Button } from '../ui/Button';
import { useDone } from '../ui/done';
import { ExerciseRow } from '../ui/ExerciseRow';
import { useGo } from '../ui/go';
import { Header } from '../ui/Header';
import { useKeyboardOpen } from '../ui/keyboard';
import { useLive } from '../ui/live';
import { FindMuscles } from '../ui/MusclePicker';
import { NewExerciseSheet } from '../ui/NewExerciseSheet';
import { readProblem } from '../ui/Problem';
import { Screen } from '../ui/Screen';
import { Search } from '../ui/Search';
import { Sheet } from '../ui/Sheet';
import { Failure, Start } from '../ui/Start';
import { useStill } from '../ui/still';
import { Switch } from '../ui/Switch';
import { Heading, Text } from '../ui/Text';
import { Toast } from '../ui/Toast';
import type { Message } from '../ui/Toast';
import { find, headings, nothingText, readPlace, searchKey } from '../view/find';
import type { Found } from '../view/find';
import { noGymText, wordsAt } from '../view/gyms';
import { startWorkout } from '../view/home';
import { NOTHING, areasOf, groupToOpen, mainMusclesOf, readGroupOrder, readWorks } from '../view/muscleGroups';
import type { MuscleGroup } from '../view/muscleGroups';
import { agoText } from '../view/names';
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
  const [picked, setPicked] = useState(NOTHING);
  const muscles = areasOf(picked);
  const [onlyHere, setOnlyHere] = useState(true);
  // Read once, so that the buttons stay where they are.
  const order = useRef<MuscleGroup[] | null>(null);
  const still = useStill();
  const live = useLive(async () => {
    const { gym, hasGyms } = await readPlace(app.store);
    const query = { text, muscles, onlyHere, gymId: gym?.id ?? null };
    order.current ??= await readGroupOrder(app.store);
    return {
      gym, hasGyms, query, order: order.current, works: await readWorks(app.store),
      results: await find(app.store, query, app.now(), app.timeZone),
    };
  }, JSON.stringify([text, muscles, onlyHere]));
  const [sheet, setSheet] = useState<'new' | 'start' | null>(null);
  // This stays while its sheet closes.
  const [target, setTarget] = useState<Target | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  useDone(setMessage);
  const isTyping = useKeyboardOpen();
  const { width, fontScale } = useWindowDimensions();
  // With large letters a name needs the whole row.
  const isAgoBelow = width / fontScale < 320;

  const { value, error } = live;
  if (!value) return error ? <Failure error={error} onRetry={live.reload} /> : <Start />;

  // The words go with the results on screen, which can be of a moment ago.
  const { gym, hasGyms, query, results } = value;
  const { main, little, elsewhere } = results;
  const isSearch = searchKey(query.text) !== '';
  const nothing = nothingText(query, query.onlyHere ? gym?.name ?? null : null, results);
  const isEmpty = main.length + little.length + elsewhere.length === 0;
  const heading = headings(query, main.length + little.length > 0);
  // Several names need the room.
  const headingSize = query.muscles.length > 1 ? { size: 22, lines: 3 } : {};
  const items: Item[] = [
    ...main,
    ...(little.length > 0 ? [{ heading: heading.little }, ...little] : []),
    ...(elsewhere.length > 0 ? [{ heading: `${wordsAt(query.gymId).notHere} yet` }, ...elsewhere] : []),
  ];

  const failed = () => setMessage({ text: 'That did not work. Try again.' });
  const close = () => setSheet(null);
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
    <View style={styles.all} {...still.catcher}>
      <Screen
        problem={readProblem(live)}
        rows={{
          data: items,
          keyExtractor: (item) => ('heading' in item ? item.heading : `${item.exerciseId} ${item.machineId}`),
          renderItem: ({ item }) => ('heading' in item ? <View style={styles.next}><Heading {...headingSize}>{item.heading}</Heading></View> : (
            <View style={styles.row}>
              <ExerciseRow
                exerciseId={item.exerciseId} title={item.title} lines={[item.detail]} onPress={() => open(item)}
                hint={isAgoBelow && item.daysAgo !== null ? agoText(item.daysAgo, '') : undefined}
                right={!isAgoBelow && item.daysAgo !== null && <Text colour="quiet" lines={2} style={styles.ago}>{agoText(item.daysAgo, '')}</Text>}
              />
            </View>
          )),
          ListFooterComponent: (
            <View style={styles.end}>
              {isEmpty && isSearch && query.muscles.length > 0 && <Button kind="other" text="Search every muscle" onPress={() => setPicked(NOTHING)} />}
              {isEmpty && !isSearch && query.onlyHere && gym && (
                <Button kind="main" text={wordsAt(gym.id).showAll} onPress={() => setOnlyHere(false)} />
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
        {results.isHomeEmpty && <Text colour="quiet" style={styles.nothing}>Home is empty. Log an exercise to add it.</Text>}
        {/* While searching, the results need the room. */}
        <FindMuscles
          picked={picked} onChange={setPicked} works={value.works} order={value.order}
          hasBody={!isTyping && !searchKey(text)} isTyping={isTyping} onMoved={still.hold}
        />
        <View style={styles.heading}>
          <View style={styles.title}>
            <Heading {...headingSize}>{heading.main}</Heading>
          </View>
          {gym && !results.isHomeEmpty && (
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
        start={{ name: text.trim(), muscles: mainMusclesOf(picked), group: groupToOpen(picked) }} gymId={gym?.id ?? null} open={sheet === 'new'} onClose={close}
        onAdded={({ id, name }) => open({ exerciseId: id, machineId: null, title: name, detail: '' })}
        onFailedLate={(name) => setMessage({ text: `${name} was not saved. Try again.` })}
      />
      <Sheet title={target?.title ?? ''} subtitle={target?.detail || undefined} open={sheet === 'start'} onClose={close}>
        <Button kind="main" text="Start workout" onPress={start} />
        <Text colour="quiet" style={styles.explain}>No workout is going on. Start one to log this.</Text>
      </Sheet>
      {/* It would not be seen under a sheet, so it waits. */}
      <Toast message={sheet ? null : message} onDone={() => setMessage(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  all: { flex: 1 },
  search: { flexDirection: 'row', marginTop: 12, marginBottom: 18 },
  heading: { minHeight: 48, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 14 },
  title: { flex: 1 },
  only: { maxWidth: '50%', textAlign: 'right' },
  nothing: { marginBottom: 12 },
  next: { marginTop: 20, marginBottom: 10 },
  row: { marginBottom: 8 },
  ago: { maxWidth: 92, textAlign: 'right' },
  end: { gap: 8, marginTop: 8 },
  explain: { marginTop: 14 },
});
