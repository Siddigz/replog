import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { toLocal } from '../core/dates';
import { useApp } from '../ui/app';
import { Button } from '../ui/Button';
import { Choices } from '../ui/Choices';
import { Header } from '../ui/Header';
import { Icon } from '../ui/Icon';
import { useImportStays } from '../ui/importFirst';
import { useLive } from '../ui/live';
import { readProblem } from '../ui/Problem';
import { answer, closeReview, runImport, useReview } from '../ui/review';
import type { Review } from '../ui/review';
import { ReviewRow } from '../ui/ReviewRow';
import { ReviewSheet } from '../ui/ReviewSheet';
import { Screen } from '../ui/Screen';
import { Failure, Start } from '../ui/Start';
import { useStill } from '../ui/still';
import { Heading, Text } from '../ui/Text';
import { colours } from '../ui/theme';
import { blockedBy, notKeptOf, partsOf, readLibrary, resultText, resultTitle, reviewOf, setsText } from '../view/review';
import type { LibraryExercise, Reviewed } from '../view/review';

/** Looking through a file of another app, importing it, and what came of it. */
export default function Import() {
  const app = useApp();
  const router = useRouter();
  const review = useReview();
  const live = useLive(() => readLibrary(app.store));
  // Android closed the app meanwhile. The answers come back with the file.
  useEffect(() => { if (!review) router.dismissTo('/settings'); }, [review, router]);

  if (!review) return <Start />;
  if (review.result) return <Result review={review} />;
  if (!live.value) return live.error ? <Failure error={live.error} onRetry={live.reload} /> : <Start />;
  return <Reviewing review={review} library={live.value} problem={readProblem(live)} />;
}

type Item = { heading: string } | Reviewed;

function Reviewing({ review, library, problem }: { review: Review; library: LibraryExercise[]; problem: ReturnType<typeof readProblem> }) {
  const app = useApp();
  const router = useRouter();
  const { data, answers, share } = review;
  const today = toLocal(app.now(), app.timeZone).date;
  const rows = useMemo(() => reviewOf(data, library, answers, today), [data, library, answers, today]);
  const items = useMemo(() => partsOf(rows).flatMap<Item>((part) => [{ heading: part.heading }, ...part.rows]), [rows]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [isOpen, setOpen] = useState(false);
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

  const looked = () => {
    still.hold();
    answer(app, (before) => ({ ...before, othersRight: true }));
  };
  const blocked = blockedBy(rows, answers, data);
  const isImporting = share !== null;
  // What comes of it is always seen.
  usePreventRemove(isImporting, () => {});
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
              {rows.some(({ isUnsure }) => !isUnsure) && (answers.othersRight
                ? <View style={styles.looked}><Icon name="tick" size={22} colour="quiet" /><Text colour="quiet">You looked through the others</Text></View>
                : <Button kind="other" text="Looks right" onPress={looked} />)}
              {isImporting ? <Progress share={share} /> : (
                <>
                  {stays && <Text style={styles.middle}>{stays}</Text>}
                  <Button kind="main" text="Import" disabled={blocked !== null} onPress={() => { void runImport(app); }} />
                  {(review.problem ?? blocked ?? !stays) && (
                    <Text colour="quiet" style={styles.middle}>{review.problem ?? blocked ?? 'You can remove it in Settings.'}</Text>
                  )}
                </>
              )}
            </View>
          ),
        }}
      >
        <Header title="Import" onBack={() => { if (!isImporting) router.back(); }} />
        <Text colour="quiet" style={styles.explain}>Nothing is saved before you tap Import. Tap an exercise to change what it becomes.</Text>
        {notKeptOf(data) && <Text colour="quiet" style={styles.explain}>{notKeptOf(data)}</Text>}
        {data.asksUnit && (
          <View style={styles.unit}>
            <Text>The file does not say what its weights are in</Text>
            <Choices
              options={[{ key: 'lb', text: 'lb' }, { key: 'kg', text: 'kg' }]} chosen={answers.unit ? [answers.unit] : []}
              onChoose={(unit) => answer(app, (before) => ({ ...before, unit }))}
            />
          </View>
        )}
      </Screen>
      <ReviewSheet
        row={rows.find(({ id }) => id === chosen) ?? null} library={library} open={isOpen && !isImporting} onClose={close}
        onAnswer={(change) => answer(app, change)}
      />
    </View>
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
  unit: { marginTop: 18, gap: 8 },
  heading: { marginTop: 24, marginBottom: 12 },
  end: { gap: 12, marginTop: 16 },
  looked: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  middle: { textAlign: 'center' },
  progress: { minHeight: 62, justifyContent: 'center', gap: 12 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: colours.button },
  done: { height: 8, borderRadius: 4, backgroundColor: colours.steel },
  result: { gap: 8, marginTop: 20 },
  left: { gap: 6, marginTop: 22 },
});
