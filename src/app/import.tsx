import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { toLocal } from '../core/dates';
import { readHere, readImported } from '../data/fitnotes';
import type { HereOf } from '../data/fitnotes';
import { useApp } from '../ui/app';
import { Button } from '../ui/Button';
import { Choices } from '../ui/Choices';
import { Header } from '../ui/Header';
import { useImportStays } from '../ui/importFirst';
import { useLive } from '../ui/live';
import { useOnce } from '../ui/once';
import { readProblem } from '../ui/Problem';
import { answer, closeReview, runImport, runOne, runStartOver, runTakeBack, useReview } from '../ui/review';
import type { Review } from '../ui/review';
import { ReviewRow } from '../ui/ReviewRow';
import { ReviewSheet, SENT } from '../ui/ReviewSheet';
import { Screen } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';
import { Failure, Start } from '../ui/Start';
import { useStill } from '../ui/still';
import { Heading, Text } from '../ui/Text';
import { colours } from '../ui/theme';
import { Toast } from '../ui/Toast';
import type { Message } from '../ui/Toast';
import { listGyms } from '../view/gyms';
import type { Gym } from '../view/gyms';
import {
  blockedBy, hasBegun, importedText, isLeft, listOf, notKeptOf, partsOf, progressOf, progressText, readLibrary, resultText, resultTitle, saveProgress, setsText,
  startOverText, unitMissing, withUnit,
} from '../view/review';
import type { LibraryExercise, Reviewed } from '../view/review';

/** Looking through a file of another app, importing it, and what came of it. */
export default function Import() {
  const router = useRouter();
  const review = useReview();
  // Android closed the app meanwhile. The answers come back with the file.
  useEffect(() => { if (!review) router.dismissTo('/settings'); }, [review, router]);

  if (!review) return <Start />;
  return review.result ? <Result review={review} /> : <Reading review={review} />;
}

function Reading({ review }: { review: Review }) {
  const { db, store } = useApp();
  const { data } = review;
  const live = useLive(async () => ({ library: await readLibrary(store), gyms: await listGyms(store), here: await readHere(db, data) }));
  if (!live.value) return live.error ? <Failure error={live.error} onRetry={live.reload} /> : <Start />;
  return <Reviewing review={review} {...live.value} problem={readProblem(live)} />;
}

type Item = { heading: string } | Reviewed;

function Reviewing({ review, library, gyms, here, problem }: { review: Review; library: LibraryExercise[]; gyms: Gym[]; here: HereOf; problem: ReturnType<typeof readProblem> }) {
  const app = useApp();
  const router = useRouter();
  const { data, share, isBusy } = review;
  const answers = useMemo(() => withUnit(review.answers, data, here), [review.answers, data, here]);
  const today = toLocal(app.now(), app.timeZone).date;
  const rows = useMemo(() => listOf(data, library, answers, today, here, gyms), [data, library, answers, today, here, gyms]);
  const items = useMemo(() => partsOf(rows).flatMap<Item>((part) => [{ heading: part.heading }, ...part.rows]), [rows]);
  // Settings tells it, also after Android closed the app. It is no harm when this fails.
  useEffect(() => { saveProgress(app.db, data, library, review.answers).catch(() => {}); }, [app.db, data, library, review.answers]);
  const [chosen, setChosen] = useState<Reviewed['id'] | null>(null);
  const [isOpen, setOpen] = useState(false);
  const [isStartingOver, setStartingOver] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const { value: found } = useLive(
    async () => ({ of: chosen, one: chosen === null ? null : await readImported(app.db, { data, only: chosen }), all: await readImported(app.db, { data }) }),
    String(chosen));
  const still = useStill();
  const stays = useImportStays();
  const close = () => {
    still.hold();
    setOpen(false);
  };
  const [press] = useState(() => (row: Reviewed) => {
    setChosen(row.id);
    setOpen(true);
  });

  const left = rows.filter(isLeft).length;
  const blocked = blockedBy(rows, answers, data);
  const isImporting = share !== null;
  // What comes of it is always seen.
  usePreventRemove(isImporting || isBusy, () => {});
  return (
    <View style={styles.all} {...still.catcher}>
      <Screen
        problem={problem}
        rows={{
          data: items,
          keyExtractor: (item) => ('heading' in item ? item.heading : item.key),
          renderItem: ({ item }) => ('heading' in item
            ? <View style={styles.heading}><Heading>{item.heading}</Heading></View> : <ReviewRow row={item} onPress={press} />),
          ListFooterComponent: (
            <View style={styles.end}>
              {isImporting ? <Progress share={share} /> : (
                <>
                  {left > 0 && (
                    <>
                      {stays && <Text style={styles.middle}>{stays}</Text>}
                      <Button kind="main" text={`Import the rest (${left})`} disabled={blocked !== null} onPress={() => { void runImport(app); }} />
                      {(review.problem ?? blocked) && <Text colour="quiet" style={styles.middle}>{review.problem ?? blocked}</Text>}
                    </>
                  )}
                  {hasBegun(rows, answers) && (
                    <Button
                      kind="pill" text="Start over" style={styles.over}
                      onPress={() => {
                        still.hold();
                        setStartingOver(true);
                      }}
                    />
                  )}
                </>
              )}
            </View>
          ),
        }}
      >
        <Header title="Import" onBack={() => { if (!isImporting) router.back(); }} />
        <Text size={19} style={styles.explain}>{progressText(progressOf(rows))}</Text>
        {left > 0 && <Text colour="quiet" style={styles.next}>Tap an exercise to import it.</Text>}
        {notKeptOf(data) && <Text colour="quiet" style={styles.explain}>{notKeptOf(data)}</Text>}
        {data.asksUnit && !here.unit && (
          <View style={styles.unit}>
            <Text>The file does not say what its weights are in</Text>
            <Choices
              options={[{ key: 'lb', text: 'lb' }, { key: 'kg', text: 'kg' }]} chosen={answers.unit ? [answers.unit] : []}
              onChoose={(unit) => answer(app, (before) => ({ ...before, unit }))}
            />
          </View>
        )}
      </Screen>
      <Toast message={message} onDone={() => setMessage(null)} />
      <ReviewSheet
        data={data} unit={answers.unit} today={today} row={rows.find(({ id }) => id === chosen) ?? null} found={found?.of === chosen ? found.one : null}
        blocked={unitMissing(answers, data)} stays={stays} library={library} gyms={gyms} open={isOpen && !isImporting} onClose={close}
        onAnswer={(change) => answer(app, change)}
        onImport={async (row) => setMessage({ text: importedText(row, await runOne(app, row)), icon: 'tick' })}
        onTakeBack={async (row) => {
          await runTakeBack(app, row);
          setMessage({ text: `${row.called}: taken back` });
        }}
      />
      <StartOver
        open={isStartingOver} text={found && (found.all?.isSent ? SENT : startOverText(found.all))} isSent={found?.all?.isSent ?? false}
        onClose={() => {
          still.hold();
          setStartingOver(false);
        }}
        onStartOver={async () => {
          await runStartOver(app);
          setMessage({ text: 'Started over' });
        }}
      />
    </View>
  );
}

interface StartOverProps { open: boolean; text: string | null; isSent: boolean; onClose(): void; onStartOver(): Promise<void> }

function StartOver({ open, text, isSent, onClose, onStartOver }: StartOverProps) {
  const { failed, clear, once, isBusy } = useOnce();
  const close = () => {
    if (isBusy()) return;
    clear();
    onClose();
  };
  return (
    <Sheet name="start over" title="Start over?" open={open} onClose={close}>
      <View style={styles.parts}>
        {text && <Text>{text}</Text>}
        {failed && <Text>That did not work. Nothing was changed.</Text>}
        {text && !isSent && (
          <Button
            kind="main" text="Start over"
            onPress={() => once(async () => {
              await onStartOver();
              onClose();
            })}
          />
        )}
        <Button kind="other" text="Keep it" onPress={close} />
      </View>
    </Sheet>
  );
}

const PATIENCE_MS = 2000;

function Progress({ share }: { share: number }) {
  const [isLong, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View accessibilityLiveRegion="polite" style={styles.progress}>
      <Text style={styles.middle}>Importing</Text>
      {isLong && <View style={styles.track}><View style={[styles.done, { width: `${share * 100}%` }]} /></View>}
    </View>
  );
}

function Result({ review: { result } }: { review: Review }) {
  const router = useRouter();
  // Settings is under this screen. The review is over once this one is left.
  useEffect(() => closeReview, []);
  const stays = useImportStays();
  const { leftOut, sets, bodyWeights } = result!;
  return (
    <Screen footer={<Button kind="main" text="Done" onPress={() => router.back()} />}>
      <Header title={resultTitle(result!)} onBack={() => router.back()} />
      <View style={styles.result}>
        <Text size={19}>{resultText(result!)}</Text>
        {sets + bodyWeights > 0 && !stays && <Text colour="quiet">You can remove it in Settings.</Text>}
        {leftOut.length > 0 && (
          <View style={styles.left}>
            <Heading>Left out</Heading>
            {leftOut.map(({ name, sets }) => <Text key={name}>{`${name}, ${setsText(sets)}`}</Text>)}
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  all: { flex: 1 },
  explain: { marginTop: 10 },
  next: { marginTop: 4 },
  unit: { marginTop: 18, gap: 8 },
  heading: { marginTop: 24, marginBottom: 12 },
  end: { gap: 12, marginTop: 16 },
  over: { alignSelf: 'center', marginTop: 12 },
  parts: { gap: 12 },
  middle: { textAlign: 'center' },
  progress: { minHeight: 62, justifyContent: 'center', gap: 12 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: colours.button },
  done: { height: 8, borderRadius: 4, backgroundColor: colours.steel },
  result: { gap: 8, marginTop: 20 },
  left: { gap: 6, marginTop: 22 },
});
