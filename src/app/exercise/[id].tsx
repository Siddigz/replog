import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../../ui/app';
import { BAR_HEIGHT, Bar } from '../../ui/Bar';
import { BestsSheet } from '../../ui/BestsSheet';
import { Button, IconButton } from '../../ui/Button';
import { EditSetSheet } from '../../ui/EditSetSheet';
import type { Amounts } from '../../ui/EditSetSheet';
import { joinedWith, useDone } from '../../ui/done';
import { ExerciseAbout } from '../../ui/ExerciseAbout';
import { ExerciseSettingsSheet } from '../../ui/ExerciseSettingsSheet';
import { useGo } from '../../ui/go';
import { Header } from '../../ui/Header';
import { HoldTimer } from '../../ui/HoldTimer';
import { useKeyboardOpen } from '../../ui/keyboard';
import { useLive } from '../../ui/live';
import type { Live } from '../../ui/live';
import { LoadStepper } from '../../ui/LoadStepper';
import { MachinePicker } from '../../ui/MachinePicker';
import { OldMachineSheet } from '../../ui/OldMachineSheet';
import { useOnce } from '../../ui/once';
import { useOpenWorkout } from '../../ui/openWorkout';
import { PictureSheet } from '../../ui/PictureSheet';
import { readProblem } from '../../ui/Problem';
import { useRest } from '../../ui/rest';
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
import { platesFor, readExercise } from '../../view/exercise';
import type { ExerciseView, TodaySet } from '../../view/exercise';
import { sideAfter, suggestedOn } from '../../view/help';
import type { Side } from '../../view/help';
import { deleteSet, editSet, logNext, undoDelete } from '../../view/logging';
import type { Changed } from '../../view/logging';
import { UNNAMED, answerSame } from '../../view/machines';
import type { OldMachine } from '../../view/machines';
import { musclesText } from '../../view/names';
import { scrollFor } from '../../view/scroll';

/** What is in the boxes when it is not what is suggested. It counts for one set only. */
interface Typed { key: string; side?: Side; weight?: number | null; reps?: number | null; seconds?: number | null }

/** A number typed for one machine, unit, empty weight or set must not be taken for another. */
const keyOf = ({ machineId, setup, next }: ExerciseView): string => `${machineId} ${setup.unit} ${setup.emptyWeight ?? 0} ${next}`;

// A second tap this soon is part of a double tap.
const DOUBLE_TAP_MS = 700;

// The boxes, the rest timer and Log set, with the space around them.
const BELOW_PLATES = 12 + 163 + 52 + 92;
const SIDES = 44;
const ABOVE_PLATES = 12;
const SMALLEST_PLATES = 60;

export default function ExerciseScreen() {
  const { id, workoutId, machineId } = useLocalSearchParams<{ id: string; workoutId: string; machineId?: string }>();
  const app = useApp();
  const router = useRouter();
  const go = useGo();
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
  const { failed, isBusy, once } = useOnce();
  const tell = useDone(setMessage);
  const [wasAsked, setWasAsked] = useState(false);
  // These stay while their sheet closes.
  const [edited, setEdited] = useState<{ set: TodaySet; number: number } | null>(null);
  const [old, setOld] = useState<{ setId: string; machines: OldMachine[] } | null>(null);
  const wasJustPressed = useRef(false);
  const isSaving = useRef(false);
  const logged = useRef<string | null>(null);

  const { height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  // Until it is measured, as tall as with three sets.
  const [contentHeight, setContentHeight] = useState(313);
  const isTyping = useKeyboardOpen();
  const { setHolding } = useRest();
  useEffect(() => {
    setHolding(startedAt !== null);
    return () => setHolding(false);
  }, [setHolding, startedAt]);

  const scroll = useRef<ScrollViewInstance>(null);
  const places = useRef({ header: 0, table: 0, lines: [] as { y: number; height: number }[], end: 0, room: 0, isOpened: false });
  const rows = live.value?.rows.length ?? 0;
  const current = Math.min(live.value?.next ?? 1, rows) - 1;
  /** Keeps the current set in sight above the boxes. */
  const follow = () => {
    const { header, table, lines, end, room, isOpened } = places.current;
    const line = lines[current];
    if (!line || end === 0 || room === 0) return;
    const top = table + line.y;
    scroll.current?.scrollTo({ y: scrollFor({ top, bottom: top + line.height, end, header, room }), animated: isOpened });
  };
  const place = (change: Partial<typeof places.current>) => {
    Object.assign(places.current, change);
    follow();
  };
  useEffect(() => {
    follow();
    if (rows > 0) places.current.isOpened = true;
  }, [current, rows]);

  const { value: view, error } = live;
  useEffect(() => {
    const set = view?.today.find((one) => one.id === logged.current);
    if (!view || !set) return;
    logged.current = null;
    // Or it would come back for a set with the same number, after this one is deleted.
    setTyped((was) => {
      const side = sideAfter(was?.side, set.weight);
      return side ? { key: keyOf(view), side } : null;
    });
    if (set.record) setMessage({ text: `New record: ${set.text}`, icon: 'trophy' });
  }, [view]);

  if (!view) return error ? <Failure error={error} onRetry={live.reload} /> : <Start />;

  const { title, setup, sides, today, next, muscles, same } = view;
  const key = keyOf(view);
  const own = typed?.key === key ? typed : null;
  // A setting is for one machine, so that has to be chosen first.
  const openSettings = () => setSheet(view.mustPickToSet ? 'machine' : 'settings');
  const isHold = view.measure === 'time';
  const side = own?.side ?? sides?.start ?? null;
  const { suggestedReps, ...suggested } = suggestedOn(view, side);
  // The hint beside last time is about the side that comes next.
  const isOtherSide = side !== (sides?.start ?? null);
  const reason = isOtherSide ? sides!.other.reason : view.reason;
  const boxes = { ...suggested, ...own };
  const { weight, reps, seconds } = boxes;
  const type = (change: Omit<Typed, 'key'>) => setTyped({ ...own, key, ...change });

  const mustPick = view.mustPick && !wasAsked;
  const close = () => {
    setSheet(null);
    setWasAsked(true);
  };
  const say = (text: string) => setMessage({ text });
  const notWorked = () => say('That did not work. Try again.');
  const over = () => { leave(async () => false).catch(notWorked); };

  const log = () => {
    if (view.mustPick) {
      setSheet('machine');
      return;
    }
    if (isSaving.current || wasJustPressed.current) return;
    wasJustPressed.current = true;
    setTimeout(() => { wasJustPressed.current = false; }, DOUBLE_TAP_MS);
    isSaving.current = true;
    setStartedAt(null);
    logNext(app.store, {
      workoutId, exerciseId: id, machineId: picked, number: next, unit: setup.unit,
      weight: isHold ? 0 : weight!, reps: isHold ? null : reps, seconds: isHold ? seconds : null, suggestedReps,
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
      wasJustPressed.current = false;
      say('That set was not saved. Try again.');
    }).finally(() => { isSaving.current = false; });
  };

  const change = async (work: Promise<Changed>) => {
    const result = await work;
    if (result === 'closed') over();
    return result;
  };
  const save = async (set: TodaySet, number: number, amounts: Amounts) => {
    const result = await change(editSet(app.store, { workoutId, setId: set.id, ...amounts }, app.now()));
    if (result === 'gone') say(`Set ${number} was already deleted.`);
  };
  const remove = () => once(async () => {
    if (!edited) return;
    close();
    const of = { workoutId, setId: edited.set.id };
    try {
      // It is gone already after a second tap.
      if (await change(deleteSet(app.store, of, app.now())) !== 'done') return;
      setMessage({
        text: `Set ${edited.number} deleted`,
        onUndo: () => { change(undoDelete(app.store, of, app.now())).catch(notWorked); },
      });
    } catch {
      notWorked();
    }
  });
  const answer = (isSame: boolean) => {
    const { gymId } = view;
    if (!same || gymId === null) return;
    once(async () => setPicked(await answerSame(app.store, { machineId: same.machineId, gymId, same: isSame })));
  };

  const plates = isHold || side === 'help' ? null : platesFor(setup, weight);
  const room = Math.floor(height - top - bottom - contentHeight - ABOVE_PLATES - BELOW_PLATES - (sides ? SIDES : 0) - TIGHT);
  const isReady = isHold ? !!seconds : weight !== null && !!reps;

  return (
    <>
      <Screen
        tight problem={readProblem(live)}
        scroll={{
          ref: scroll, stickyHeaderIndices: [0],
          onLayout: ({ nativeEvent: { layout } }) => place({ room: layout.height }),
          onContentSizeChange: (_, end) => {
            setContentHeight(end);
            place({ end });
          },
        }}
        footer={(
          <>
            {/* With the keyboard open there is only room for the sets. */}
            {plates && !isTyping && (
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
                  label="Seconds" value={seconds} step={5}
                  onChange={(value) => {
                    setStartedAt(null);
                    type({ seconds: value });
                  }}
                />
              ) : (
                <>
                  {side ? (
                    <LoadStepper
                      side={side} weight={weight ?? 0} unit={setup.unit} step={setup.step} start={setup.emptyWeight ?? 0}
                      onSide={(chosen) => setTyped({ key, side: chosen })} onChange={(value) => type({ weight: value })}
                    />
                  ) : (
                    <Stepper
                      label={view.noWeight ? 'Added weight' : 'Weight'} unit={setup.unit} value={weight} step={setup.step}
                      start={setup.emptyWeight ?? 0}
                      onChange={(value) => type({ weight: value })}
                    />
                  )}
                  <Stepper label="Reps" value={reps} step={1} onChange={(value) => type({ reps: value })} />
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
            <RestTimer />
            <Button kind="log" text={`Log set ${next}`} disabled={!isReady && !view.mustPick} onPress={log} />
          </>
        )}
      >
        <View style={styles.header} onLayout={({ nativeEvent: { layout } }) => place({ header: layout.height })}>
          <Header title={title} onBack={() => router.back()} onTitle={view.canPick ? () => setSheet('machine') : undefined}>
            <IconButton icon="trophy" label="Your best" onPress={() => setSheet('bests')} />
            <IconButton icon="settings" label="Settings of this exercise" onPress={openSettings} />
          </Header>
        </View>
        <ExerciseAbout exerciseId={id} view={view} onNote={openSettings} onPicture={() => setSheet('picture')} />
        <SetTable
          rows={isOtherSide ? view.rows.map((row) => ({ ...row, hint: null })) : view.rows}
          onEarlier={view.rows.some(({ last }) => last !== null) ? () => {
            void go({ pathname: '/workouts', params: { exerciseId: id, ...(view.machineId !== null && { machineId: view.machineId }) } });
          } : undefined}
          onPress={(set, number) => {
            setEdited({ set, number });
            setSheet('edit');
          }}
          onLayout={({ y }) => place({ table: y })}
          onLine={(i, line) => {
            places.current.lines[i] = line;
            if (i === current) follow();
          }}
        />
        {reason && <Text colour="quiet" lines={2} style={styles.reason}>{reason}</Text>}
      </Screen>

      <BestsSheet bests={view.bests} unit={setup.unit} name={title} reps={reps} open={sheet === 'bests'} onClose={close} />
      <PictureSheet exerciseId={id} title={title} muscles={musclesText(muscles)} open={sheet === 'picture'} onClose={close} />
      <ExerciseSettingsSheet
        exerciseId={id} machineId={view.machineId ?? (picked === UNNAMED ? UNNAMED : null)} gymId={view.gymId} title={title}
        open={sheet === 'settings'} onClose={close}
        onMachine={(machine) => {
          setPicked(machine);
          // The numbers typed before the machine was added are for the same one.
          if (own) setTyped({ ...own, key: keyOf({ ...view, machineId: machine }) });
        }}
        onDone={(done, isGone) => {
          // The message would not be seen under the sheet.
          close();
          if (!isGone) return tell(done);
          // The screen under this one tells it.
          app.justDone = done;
          router.back();
        }}
        onFailedLate={() => say('The settings were not saved. Try again.')}
      />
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
          onSave={(amounts) => save(edited.set, edited.number, amounts)}
          onDelete={remove} onFailedLate={() => say(`Set ${edited.number} was not changed. Try again.`)}
        />
      )}
      {old && (
        <OldMachineSheet
          exerciseId={id} setId={old.setId} machines={old.machines} open={sheet === 'old'} onClose={close}
          onJoined={(joined) => {
            setPicked(joined.machineId);
            close();
            const done = joined.undo?.added?.sets.length && joinedWith(app, joined, setPicked);
            if (done) tell(done);
          }}
        />
      )}
      {/* A switch in the settings can put the machine at another gym only. */}
      {same && (
        <SameMachineSheet
          exerciseId={id} question={same} open={sheet !== 'settings'} failed={failed} onAnswer={answer}
          onClose={() => { if (!isBusy()) router.back(); }}
        />
      )}
      {/* It would not be seen under a sheet, so it waits. */}
      <Toast message={sheet ? null : message} onDone={() => setMessage(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  header: { paddingTop: TIGHT, paddingBottom: 4, backgroundColor: colours.background },
  reason: { marginTop: 8 },
  bar: { marginTop: 12 },
  boxes: { flexDirection: 'row', gap: 10, marginTop: 12 },
  hold: { marginTop: 10 },
});
