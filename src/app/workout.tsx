import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Focus, Group } from '../core/groups';
import { HOME, isHome } from '../core/home';
import { useApp } from '../ui/app';
import { Button, Press } from '../ui/Button';
import { Chips } from '../ui/Chips';
import { DayTypeSheet, MORE_DAYS } from '../ui/DayTypeSheet';
import { hiddenAt, useDone } from '../ui/done';
import { DoneCard } from '../ui/DoneCard';
import { NewGymLine } from '../ui/NewGymLine';
import { ExerciseRow } from '../ui/ExerciseRow';
import { useGo } from '../ui/go';
import { useLive } from '../ui/live';
import type { Live } from '../ui/live';
import { NextRow, ROW_GAP } from '../ui/NextRow';
import { useOpenWorkout } from '../ui/openWorkout';
import { Plate } from '../ui/Plate';
import { readProblem } from '../ui/Problem';
import { RestSheet } from '../ui/RestSheet';
import { Screen } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';
import { Failure, Start } from '../ui/Start';
import { Heading, Text } from '../ui/Text';
import { underMessage } from '../ui/still';
import { useSwipes } from '../ui/swipes';
import { Toast } from '../ui/Toast';
import type { Message } from '../ui/Toast';
import { takeOut } from '../view/gymList';
import { noGymText, wordsAt } from '../view/gyms';
import { nextRows } from '../view/swipes';
import { dayText, endWorkout, minutesSince, nextHint, readWorkout, setFocus } from '../view/workout';
import type { NextExercise, Workout } from '../view/workout';

const DAYS: { key: Focus | 'any' | 'more'; text: string }[] = [
  { key: 'any', text: 'Any' }, { key: 'push', text: 'Push' }, { key: 'pull', text: 'Pull' }, { key: 'legs', text: 'Legs' },
  { key: 'more', text: 'More' },
];

export default function WorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const app = useApp();
  const go = useGo();
  const { now, leave } = useOpenWorkout(id);
  const swiping = useSwipes();
  // One that has ended stays on screen until this screen is left.
  const live: Live<Workout | null> = useLive(
    async () => await readWorkout(app.store, id, app.now(), app.timeZone, swiping.asked) ?? live.value, `${swiping.asked}`,
  );
  const [sheet, setSheet] = useState<'day' | 'rest' | 'hide' | 'empty' | null>(null);
  // These stay while their sheet closes.
  const [group, setGroup] = useState<Group | null>(null);
  const [held, setHeld] = useState<NextExercise | null>(null);
  // Until its sheet has gone, the button can be pressed again.
  const canHide = useRef(false);
  const [message, setMessage] = useState<Message | null>(null);
  const tell = useDone(setMessage);

  const { value: workout, error } = live;
  // With the new suggestions, and not before they are there.
  useEffect(swiping.clear, [workout?.focus, swiping.clear]);
  if (!workout) return error ? <Failure error={error} onRetry={live.reload} /> : <Start />;

  const { gymId, gymName, hasGyms, focus, rest, next, pace, isHomeEmpty, done } = workout;
  const close = () => setSheet(null);
  const failed = () => setMessage({ text: 'That did not work. Try again.' });
  const choose = (chosen: Focus | null) => {
    if (chosen === focus) swiping.clear();
    setFocus(app.store, id, chosen, app.now()).catch(failed);
  };
  const rows = nextRows(next, swiping.swipes);
  const open = ({ exerciseId, machineId }: { exerciseId: string; machineId: string | null }) => {
    void go({ pathname: '/exercise/[id]', params: { id: exerciseId, workoutId: id, ...(machineId !== null && { machineId }) } });
  };
  const end = () => {
    close();
    leave(() => endWorkout(app.store, id, app.now())).catch(failed);
  };
  const hide = () => {
    close();
    if (!canHide.current || !held || gymId === null || gymName === null) return;
    canHide.current = false;
    takeOut(app.store, held, gymId)
      .then((rows) => tell(hiddenAt(app, held.title, gymName, rows)), failed);
  };

  return (
    <>
      <Screen problem={readProblem(live)}>
        <View style={styles.top} {...underMessage.catcher}>
          <View style={styles.time}>
            <Text colour="quiet" lines={2} style={styles.day}>{dayText(workout)}</Text>
            <Text kind="title" size={50} fit style={styles.minutes}>{minutesSince(workout.startedAt, now)} min</Text>
          </View>
          <Button kind="outline" text="End workout" onPress={() => (done.length > 0 ? end() : setSheet('empty'))} />
        </View>

        <NewGymLine workoutId={id} onMessage={setMessage} />

        <Heading>Days rested</Heading>
        <View style={styles.plates}>
          {rest.map((one) => (
            <Plate
              key={one.group} group={one.group} days={one.days}
              onPress={() => {
                setGroup(one.group);
                setSheet('rest');
              }}
            />
          ))}
        </View>

        <Heading>Do next</Heading>
        {pace !== null && <Text colour="quiet" style={styles.pace}>{pace}</Text>}
        <View style={styles.next}>
          {!isHomeEmpty && (
            <Chips
              fill options={DAYS} chosen={focus === null ? 'any' : MORE_DAYS.some((day) => day.focus === focus) ? 'more' : focus}
              onChoose={(key) => (key === 'more' ? setSheet('day') : choose(key === 'any' ? null : key))}
            />
          )}
          <View style={styles.list}>
            {rows.length > 0 && (
              <View style={styles.rows}>
                {rows.map(({ exercise: one, isClosing }) => (
                  <NextRow
                    key={one.exerciseId} isClosing={isClosing} isEntering={swiping.swipes.closing.length > 0} isStill={swiping.isStill}
                    onSwipe={() => swiping.swipe(one.exerciseId)} onClosed={() => swiping.closed(one.exerciseId)}
                  >
                    {(onHeld) => (
                      <ExerciseRow
                        exerciseId={one.exerciseId} title={one.title} large
                        lines={one.type ? [one.type, one.reason] : [one.reason]}
                        hint={nextHint(one)}
                        onPress={() => open(one)}
                        onLongPress={gymId === null ? undefined : () => {
                          onHeld();
                          canHide.current = true;
                          setHeld(one);
                          setSheet('hide');
                        }}
                        onNotNow={() => swiping.swipe(one.exerciseId)}
                      />
                    )}
                  </NextRow>
                ))}
              </View>
            )}
            {rows.length === 0 && next.length > 0 && (
              <Press onPress={swiping.clear} style={styles.again}><Text colour="quiet" size={15}>No more for now. Show them again</Text></Press>
            )}
            {next.length === 0 && !isHomeEmpty && <Text colour="quiet">Nothing left to suggest{focus && ' for today’s focus'}.</Text>}
            {next.length === 0 && isHome(gymId) && (
              <Button kind="main" text="Choose what you do at home" onPress={() => { void go({ pathname: '/gym/[id]', params: { id: HOME.id } }); }} />
            )}
            {gymId === null && <Text colour="quiet">{noGymText(hasGyms, 'get its machines here too')}</Text>}
            <Button kind="tool" icon="search" text="Find another exercise" onPress={() => { void go({ pathname: '/find', params: { workoutId: id } }); }} />
          </View>
        </View>

        <Heading>Done today</Heading>
        <View style={[styles.list, styles.done]}>
          {done.map((one) => <DoneCard key={`${one.exerciseId} ${one.machineId}`} exercise={one} onPress={one.isDeleted ? undefined : () => open(one)} />)}
          {done.length === 0 && <Text colour="quiet">Nothing yet. Tap an exercise to log a set.</Text>}
        </View>
      </Screen>

      <DayTypeSheet
        open={sheet === 'day'} chosen={focus} onClose={close}
        onChoose={(chosen) => {
          close();
          choose(chosen);
        }}
      />
      <RestSheet rest={rest.find((one) => one.group === group) ?? null} open={sheet === 'rest'} onClose={close} />
      <Sheet name="hide" title={held?.title ?? ''} subtitle={held?.type ?? undefined} open={sheet === 'hide'} onClose={close}>
        <Button kind="other" text={wordsAt(gymId).notHere} onPress={hide} />
        <Text colour="quiet" style={styles.explain}>Stops suggesting it here. Logging it brings it back.</Text>
      </Sheet>
      <Sheet name="remove workout" title="Nothing logged. Remove this workout?" open={sheet === 'empty'} onClose={close}>
        <View style={styles.list}>
          <Button kind="main" text="Remove" onPress={end} />
          <Button kind="other" text="Keep going" onPress={close} />
        </View>
      </Sheet>
      {/* It would not be seen under a sheet, so it waits. */}
      <Toast message={sheet ? null : message} onDone={() => setMessage(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 24 },
  time: { flex: 1 },
  // As close as in the design.
  day: { marginVertical: -1 },
  minutes: { marginVertical: -6 },
  plates: { flexDirection: 'row', gap: 4, marginTop: 8, marginHorizontal: -4, marginBottom: 21 },
  pace: { marginTop: 4 },
  next: { gap: 10, marginTop: 10, marginBottom: 26 },
  list: { gap: 8 },
  // The last row brings its own space.
  rows: { marginBottom: -ROW_GAP },
  again: { minHeight: 48, justifyContent: 'center' },
  done: { marginTop: 10 },
  explain: { marginTop: 14 },
});
