import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../../ui/app';
import { BAR_HEIGHT, Bar } from '../../ui/Bar';
import { BestsSheet } from '../../ui/BestsSheet';
import { Body } from '../../ui/Body';
import { Button, IconButton } from '../../ui/Button';
import { EditSetSheet } from '../../ui/EditSetSheet';
import { ExerciseSettingsSheet } from '../../ui/ExerciseSettingsSheet';
import { Header } from '../../ui/Header';
import { HoldTimer } from '../../ui/HoldTimer';
import { useLive } from '../../ui/live';
import type { Live } from '../../ui/live';
import { MachinePicker } from '../../ui/MachinePicker';
import { OldMachineSheet } from '../../ui/OldMachineSheet';
import { useOpenWorkout } from '../../ui/openWorkout';
import { Thumb } from '../../ui/Picture';
import { PictureSheet } from '../../ui/PictureSheet';
import { readProblem } from '../../ui/Problem';
import { RestTimer } from '../../ui/RestTimer';
import { SameMachineSheet } from '../../ui/SameMachineSheet';
import { Screen, TIGHT } from '../../ui/Screen';
import { SetTable } from '../../ui/SetTable';
import { Failure, Start } from '../../ui/Start';
import { Stepper } from '../../ui/Stepper';
import { Text } from '../../ui/Text';
import { colours } from '../../ui/theme';
import { Toast } from '../../ui/Toast';
import type { Message } from '../../ui/Toast';
import {
  answerSame, attachOld, deleteSet, editSet, logNext, platesFor, readExercise, undoDelete,
} from '../../view/exercise';
import type { ExerciseView, OldMachine, TodaySet } from '../../view/exercise';
import { capital, musclesText } from '../../view/names';

/** What is in the boxes when it is not what is suggested. It counts for one set only. */
interface Typed { key: string; weight?: number | null; reps?: number | null; seconds?: number | null }

// A second tap this soon is part of a double tap.
const DOUBLE_TAP_MS = 700;

// The rest timer, Log set and the boxes, with the space between them. The timer counts also when there is none, or the
// plates would change size with it.
const BELOW_PLATES = 44 + 92 + 163 + 2 * 12;
const SMALLEST_PLATES = 60;

export default function ExerciseScreen() {
  const { id, workoutId, machineId } = useLocalSearchParams<{ id: string; workoutId: string; machineId?: string }>();
  const app = useApp();
  const router = useRouter();
  const { leave } = useOpenWorkout(workoutId);
  const [picked, setPicked] = useState(machineId ?? null);
  // What was last on screen stays when the workout has ended, until this screen is left.
  const live: Live<ExerciseView | null> = useLive(async () => await readExercise(
    app.store, { exerciseId: id, machineId: picked, workoutId }, app.now(), app.timeZone,
  ) ?? live.value, picked ?? '');
  const [sheet, setSheet] = useState<'bests' | 'picture' | 'settings' | 'machine' | 'edit' | 'old' | null>(null);
  const [typed, setTyped] = useState<Typed | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [failed, setFailed] = useState(false);
  const [wasAsked, setWasAsked] = useState(false);
  // These stay while their sheet closes.
  const [edited, setEdited] = useState<{ set: TodaySet; number: number } | null>(null);
  const [old, setOld] = useState<{ setId: string; machines: OldMachine[] } | null>(null);
  const pressedAt = useRef(-Infinity);
  const isSaving = useRef(false);
  const logged = useRef<string | null>(null);

  const { height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  // Until it is measured, as tall as with three sets.
  const [abovePlates, setAbovePlates] = useState(305);

  const { value: view, error } = live;
  useEffect(() => {
    const set = view?.today.find((one) => one.id === logged.current);
    if (!set) return;
    logged.current = null;
    if (set.record) setMessage({ text: `New record: ${set.text}`, icon: 'trophy' });
  }, [view]);

  if (!view) return error ? <Failure error={error} onRetry={live.reload} /> : <Start />;

  const { title, setup, suggestion, today, next, muscles, note, reason, rest, same } = view;
  const key = `${view.machineId} ${next}`;
  const own = typed?.key === key ? typed : null;
  const isHold = view.measure === 'time';
  const suggested = {
    weight: suggestion && 'weight' in suggestion ? suggestion.weight : view.noWeight ? 0 : null,
    reps: suggestion && 'reps' in suggestion ? suggestion.reps : null,
    seconds: suggestion && 'seconds' in suggestion ? suggestion.seconds : null,
  };
  const boxes = { ...suggested, ...own };
  const { weight, reps, seconds } = boxes;
  const type = (change: Omit<Typed, 'key'>) => setTyped({ ...own, key, ...change });

  const mustPick = view.mustPick && !wasAsked;
  const close = () => {
    setSheet(null);
    setWasAsked(true);
    setFailed(false);
  };
  const say = (text: string) => setMessage({ text });
  const notWorked = () => say('That did not work. Try again.');
  const over = () => { leave(async () => {}).catch(notWorked); };

  const log = () => {
    if (view.mustPick) {
      setSheet('machine');
      return;
    }
    if (isSaving.current || app.now() - pressedAt.current < DOUBLE_TAP_MS) return;
    pressedAt.current = app.now();
    isSaving.current = true;
    setStartedAt(null);
    logNext(app.store, {
      workoutId, exerciseId: id, machineId: picked, number: next, unit: setup.unit,
      weight: isHold ? 0 : weight!, reps: isHold ? null : reps, seconds: isHold ? seconds : null, suggestedReps: suggested.reps,
    }, app.now()).then((result) => {
      if (result === 'closed') over();
      else if (result === 'already') live.reload();
      else {
        logged.current = result.id;
        if (result.old.length > 0) {
          setOld({ setId: result.id, machines: result.old });
          setSheet('old');
        }
      }
    }, () => {
      pressedAt.current = -Infinity;
      say('That set was not saved. Try again.');
    }).finally(() => { isSaving.current = false; });
  };

  const change = async (work: Promise<boolean>) => { if (!await work) over(); };
  const remove = () => {
    if (!edited) return;
    close();
    const of = { workoutId, setId: edited.set.id };
    deleteSet(app.store, of, app.now()).then((done) => {
      if (!done) return over();
      setMessage({
        text: `Set ${edited.number} deleted`,
        onUndo: () => { change(undoDelete(app.store, of, app.now())).catch(notWorked); },
      });
    }, notWorked);
  };
  const answerOld = (oldId: string | null) => {
    if (oldId === null || !old) {
      close();
      return;
    }
    attachOld(app.store, { setId: old.setId, oldId }).then(() => {
      setPicked(oldId);
      close();
    }, () => setFailed(true));
  };
  const answer = (isSame: boolean) => {
    if (!same || view.gymId === null) return;
    answerSame(app.store, { machineId: same.machineId, gymId: view.gymId, same: isSame }).then((machine) => {
      setFailed(false);
      setPicked(machine);
    }, () => setFailed(true));
  };

  const plates = isHold ? null : platesFor(setup, weight);
  const room = height - top - bottom - 3 * TIGHT - BELOW_PLATES - abovePlates;
  const isReady = isHold ? !!seconds : weight !== null && !!reps;
  const bodyColours = Object.fromEntries([
    ...muscles.secondary.map((muscle) => [muscle, colours.gold]), ...muscles.primary.map((muscle) => [muscle, colours.muscle]),
  ]);

  return (
    <>
      <Screen tight problem={readProblem(live)} footer={(
        <>
          {rest && <RestTimer key={rest.setId} rest={rest} />}
          <Button kind="log" text={`Log set ${next}`} disabled={!isReady && !view.mustPick} onPress={log} />
        </>
      )}>
        <View onLayout={({ nativeEvent: { layout } }) => setAbovePlates(layout.height)}>
          <Header title={title} onBack={() => router.back()} onTitle={view.canPick ? () => setSheet('machine') : undefined}>
            <IconButton icon="trophy" label="Your best" onPress={() => setSheet('bests')} />
            <IconButton icon="settings" label="Settings of this exercise" onPress={() => setSheet('settings')} />
          </Header>
          <View style={styles.about}>
            <Body colours={bodyColours} height={100} />
            <View style={styles.words}>
              {view.type && <Text lines={2}>{view.type}</Text>}
              <Muscles names={muscles.primary} colour={colours.muscle} main />
              <Muscles names={muscles.secondary} colour={colours.gold} />
              {note && <Text colour="quiet" lines={2}>{note}</Text>}
            </View>
            <Thumb exerciseId={id} width={78} height={92} colour="card" onPress={() => setSheet('picture')} />
          </View>
          <SetTable
            rows={view.rows}
            onPress={(set, number) => {
              setEdited({ set, number });
              setSheet('edit');
            }}
          />
          {reason && <Text colour="quiet" lines={2} style={styles.reason}>{reason}</Text>}
        </View>
        {plates && (
          <View style={styles.bar}>
            <Bar
              plates={plates.plates} unit={setup.unit} makes={plates.makes}
              height={Math.min(BAR_HEIGHT, Math.max(SMALLEST_PLATES, room))}
            />
          </View>
        )}
        <View style={styles.boxes}>
          {isHold ? (
            <Stepper
              label="Seconds" value={seconds} step={5} min={1}
              onChange={(value) => {
                setStartedAt(null);
                type({ seconds: value });
              }}
            />
          ) : (
            <>
              <Stepper
                label={view.noWeight ? 'Added weight' : 'Weight'} unit={setup.unit} value={weight} step={setup.step} min={0}
                onChange={(value) => type({ weight: value })}
              />
              <Stepper label="Reps" value={reps} step={1} min={1} onChange={(value) => type({ reps: value })} />
            </>
          )}
        </View>
        {isHold && (
          <View style={styles.hold}>
            <HoldTimer
              startedAt={startedAt} onStart={() => setStartedAt(app.now())} onStop={() => setStartedAt(null)}
              onSeconds={(value) => type({ seconds: value })}
            />
          </View>
        )}
      </Screen>

      <BestsSheet bests={view.bests} unit={setup.unit} name={title} reps={reps} open={sheet === 'bests'} onClose={close} />
      <PictureSheet exerciseId={id} title={title} muscles={musclesText(muscles)} open={sheet === 'picture'} onClose={close} />
      <ExerciseSettingsSheet title={title} open={sheet === 'settings'} onClose={close} />
      <MachinePicker
        exercise={view.type ?? title} machines={view.machines} chosen={view.machineId} open={sheet === 'machine' || mustPick}
        onPick={(machine) => {
          setPicked(machine);
          close();
        }}
        onClose={close}
      />
      {edited && (
        <EditSetSheet
          set={edited.set} number={edited.number} name={title} setup={setup} open={sheet === 'edit'} onClose={close}
          onSave={(amounts) => change(editSet(app.store, { workoutId, setId: edited.set.id, ...amounts }, app.now()))}
          onDelete={remove} onFailedLate={() => say(`Set ${edited.number} was not changed. Try again.`)}
        />
      )}
      {old && (
        <OldMachineSheet
          exerciseId={id} machines={old.machines} open={sheet === 'old'} failed={failed} onAnswer={answerOld} onClose={close}
        />
      )}
      {same && (
        <SameMachineSheet exerciseId={id} question={same} open failed={failed} onAnswer={answer} onClose={() => router.back()} />
      )}
      {/* It would not be seen under a sheet, so it waits. */}
      <Toast message={sheet ? null : message} onDone={() => setMessage(null)} />
    </>
  );
}

function Muscles({ names, colour, main = false }: { names: string[]; colour: string; main?: boolean }) {
  if (names.length === 0) return null;
  return (
    <View style={styles.muscles}>
      <View style={[styles.dot, { backgroundColor: colour }]} />
      <Text kind={main ? 'strong' : 'text'} lines={2} style={styles.names}>{capital(names.join(', '))}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  about: { flexDirection: 'row', alignItems: 'center', gap: 14, marginVertical: 12 },
  words: { flex: 1, gap: 2 },
  muscles: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  names: { flex: 1 },
  reason: { marginTop: 8 },
  bar: { marginTop: 12 },
  boxes: { flexDirection: 'row', gap: 10, marginTop: 12 },
  hold: { marginTop: 10 },
});
