import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { LocalDate, Unit } from '../core/types';
import { WEIGHTS } from '../data/fitnotes';
import type { FitnotesData, Found } from '../data/fitnotes';
import { fileSetsOf } from '../view/fileSets';
import type { FileRow } from '../view/fileSets';
import { HOME } from '../core/home';
import { placesFor } from '../view/gyms';
import type { Gym } from '../view/gyms';
import { answersFrom, removalText, searchLibrary, toggleGym, togglePlace } from '../view/review';
import type { Answers, LibraryExercise, Reviewed } from '../view/review';
import { Button } from './Button';
import { Row } from './Card';
import { ExerciseRow } from './ExerciseRow';
import { GymChoices } from './GymChoices';
import { NewExerciseSheet } from './NewExerciseSheet';
import { useOnce } from './once';
import { KindPicture, KindThumb, Picture, Thumb } from './Picture';
import { Search } from './Search';
import { Sheet } from './Sheet';
import { useStill } from './still';
import { Text } from './Text';
import { colours } from './theme';

/** What is shown large, and the page it was opened from. */
interface Large { of: NonNullable<Reviewed['pictured']>; name: string; from: 'main' | 'choose' }

interface ReviewSheetProps {
  data: FitnotesData;
  /** What the owner said that its weights are in. */
  unit: Unit | undefined;
  today: LocalDate;
  row: Reviewed | null;
  /** What is imported of it, or null when that is nothing or not known yet. */
  found: Found | null;
  /** What has to be done before it can be imported, or null. */
  blocked: string | null;
  /** What to say when it cannot be taken back after, or null. */
  stays: string | null;
  library: LibraryExercise[];
  gyms: Gym[];
  open: boolean;
  onClose(): void;
  onAnswer(change: (answers: Answers) => Answers): void;
  /** The sheet stays until these are done, and tells when they fail. */
  onImport(row: Reviewed): Promise<unknown>;
  onTakeBack(row: Reviewed): Promise<unknown>;
}

/** More are found by typing. */
const SHOWN = 20;
/** The workouts that show at first, and how many fill the sheet. */
const NEWEST = 3;
const FILLS = 20;
const THUMB = { width: 72, height: 62 };
/** The places of an exercise without machines. */
const DONE_AT: Gym[] = [{ id: 'gym', name: 'Gym' }, HOME];

export const SENT = 'It can be in your online backup already, so it can’t be taken back any more.';

/** What an exercise of the file becomes, with importing it and taking it back. */
export function ReviewSheet({ data, unit, today, row: now, found, blocked, stays, library, gyms, open, onClose, onAnswer, onImport, onTakeBack }: ReviewSheetProps) {
  // It stays as it was while the sheet closes.
  const held = useRef(now);
  if (open) held.current = now;
  const row = held.current;
  const { failed, refusal, clear, once, isBusy } = useOnce();
  const [step, setStep] = useState<'main' | 'sets' | 'choose' | 'own' | 'picture'>('main');
  const [large, setLarge] = useState<Large | null>(null);
  const still = useStill();
  const [text, setText] = useState('');
  useEffect(() => {
    if (!open) return;
    still.hold();
    clear();
    setStep('main');
    setText('');
  }, [open, row?.key]);
  const results = useMemo(() => (row && step === 'choose' ? searchLibrary(library, row, text) : []), [library, row, step, text]);
  const id = row?.id;
  const inFile = useMemo(() => (id === undefined ? null : fileSetsOf(data, id, unit, today)), [data, id, unit, today]);
  if (!row || !inFile) return null;

  const { becomes, sameAs, state } = row;
  const answer = (change: Parameters<typeof answersFrom>[2]) => {
    if (!isBusy()) onAnswer((answers) => answersFrom(answers, row, change));
  };
  const close = () => { if (!isBusy()) onClose(); };
  /** What is chosen shows on the first step, with the button that imports it. */
  const choose = (change: Parameters<typeof answersFrom>[2]) => {
    answer(change);
    goTo('main');
  };
  const run = (work: (row: Reviewed) => Promise<unknown>) => once(async () => {
    await work(row);
    onClose();
  });
  const isWeights = row.id === WEIGHTS;
  // What a newer file has more goes where the rest is.
  const canChoose = !isWeights && (state === 'new' || (state === 'some' && row.isUnsure));
  const canImport = (state === 'new' || state === 'some') && (isWeights || (becomes !== null && becomes.to !== 'skip'));
  const own = becomes?.to === 'own' ? becomes : null;
  // The places are right below it, and must not move when one is chosen.
  const summary = canChoose && becomes && becomes.to !== 'skip' ? row.what : row.text;
  function goTo(next: typeof step) {
    if (isBusy()) return;
    clear();
    still.hold();
    setStep(next);
  }
  const back = () => goTo(isLarge ? large.from : 'main');
  const enlarge = (next: Large) => {
    setLarge(next);
    goTo('picture');
  };
  const isLarge = step === 'picture' && large !== null;
  const offered = isLarge && large.from === 'choose' && 'exerciseId' in large.of ? large.of : null;
  const { pictured } = row;
  const thumb = { ...THUMB, onPress: () => { if (pictured) enlarge({ of: pictured, name: row.title, from: 'main' }); } };
  const [newest, ...earlier] = inFile.rows.slice(0, NEWEST);
  return (
    <>
      <Sheet
        name="review" title={isLarge ? large.name : row.title} subtitle={isLarge ? undefined : row.detail} open={open && step !== 'own'} onClose={close}
        onBack={step === 'main' ? undefined : back} page={isLarge ? `picture of ${large.name}` : step}
        rows={step === 'sets' ? {
          data: inFile.rows, keyExtractor: ({ key }) => key, initialNumToRender: FILLS, renderItem: ({ item, index }) => <InFile row={item} isFirst={index === 0} />,
        } : undefined}
        footer={(step === 'sets' || isLarge) && (
          <View style={styles.footer} {...still.catcher}>
            <Button kind="other" text="Back" style={styles.half} onPress={back} />
            {offered && <Button kind="main" text="Choose this" style={styles.half} onPress={() => choose({ becomes: { to: 'library', ...offered } })} />}
          </View>
        )}
      >
        {isLarge ? ('kind' in large.of ? <KindPicture kind={large.of.kind} /> : <Picture exerciseId={large.of.exerciseId} />) : step === 'choose' ? (
          <View style={styles.parts} {...still.catcher}>
            <Text colour="quiet">{inFile.last}</Text>
            <Search value={text} onChange={setText} placeholder="Search exercises" />
            {results.slice(0, SHOWN).map(({ id, name }) => (
              <ExerciseRow
                key={id} exerciseId={id} title={name} lines={[]} onPress={() => choose({ becomes: { to: 'library', exerciseId: id } })}
                onPicture={() => enlarge({ of: { exerciseId: id }, name, from: 'choose' })}
              />
            ))}
            {results.length === 0 && <Text colour="quiet">Nothing found. Only exercises measured the same way are listed.</Text>}
            {results.length > SHOWN && <Text colour="quiet">Type a part of the name to see others.</Text>}
            <Button kind="other" text="Back" onPress={back} />
          </View>
        ) : (
          <View style={styles.parts} {...still.catcher}>
            {(newest || pictured) && (
              <View style={styles.inFile}>
                <View style={styles.top}>
                  <View style={styles.beside}>
                    {inFile.best && <Text size={19} style={styles.best}>{inFile.best}</Text>}
                    {newest && <InFile row={newest} isFirst />}
                  </View>
                  {pictured && ('kind' in pictured ? <KindThumb kind={pictured.kind} {...thumb} /> : <Thumb exerciseId={pictured.exerciseId} {...thumb} />)}
                </View>
                {earlier.map((one) => <InFile key={one.key} row={one} isFirst={false} />)}
                {inFile.rows.length > NEWEST && <Row title={inFile.all} onPress={() => goTo('sets')} />}
              </View>
            )}
            {summary !== '' && <Text size={19}>{summary}</Text>}
            {canImport && row.help && <Text colour="gold">{row.help}</Text>}
            {row.notKept && <Text colour="gold">{row.notKept}</Text>}
            {sameAs.length > 0 && <Text colour="quiet">{`One history with ${sameAs.join(', ')} in your file`}</Text>}
            {canChoose && row.gyms && (
              <View>
                <Text size={15} colour="quiet" style={styles.label}>Which gyms is it at?</Text>
                <GymChoices
                  gyms={placesFor(gyms)} chosen={row.gyms}
                  onPress={(gymId) => { if (!isBusy()) onAnswer((answers) => toggleGym(answers, row, gymId)); }}
                />
                <Text size={15} colour="quiet" style={styles.unsure}>Not sure? Choose none. RepLog asks after your first set.</Text>
              </View>
            )}
            {canChoose && !row.gyms && becomes?.to !== 'skip' && (
              <View>
                <Text size={15} colour="quiet" style={styles.label}>Done at</Text>
                <GymChoices
                  gyms={DONE_AT} chosen={row.both ? ['gym', HOME.id] : [row.home ? HOME.id : 'gym']}
                  onPress={(id) => { if (!isBusy()) onAnswer((answers) => togglePlace(answers, row, id === HOME.id ? 'home' : 'gym')); }}
                />
              </View>
            )}
            {canImport && (blocked ?? stays) && <Text colour="quiet">{blocked ?? stays}</Text>}
            {failed && <Text>{refusal ?? 'That did not work. Nothing was changed.'}</Text>}
            {canImport && <Button kind="main" text="Import" disabled={blocked !== null} onPress={() => run(onImport)} />}
            {canChoose && <Button kind="other" text={becomes?.to === 'library' ? 'Choose another exercise' : 'Choose an exercise'} onPress={() => goTo('choose')} />}
            {canChoose && <Button kind="other" text={own ? 'Change your own' : 'Add as my own'} onPress={() => goTo('own')} />}
            {canChoose && becomes?.to !== 'skip' && (
              <Button
                kind="other" text="Leave it out"
                onPress={() => {
                  if (isBusy()) return;
                  answer({ becomes: { to: 'skip' } });
                  onClose();
                }}
              />
            )}
            {(state === 'imported' || state === 'some') && (
              <>
                {found && <Text colour="quiet">{found.isSent ? SENT : removalText(found)}</Text>}
                {found && !found.isSent && <Button kind="other" text="Take it back" onPress={() => run(onTakeBack)} />}
              </>
            )}
          </View>
        )}
      </Sheet>
      <NewExerciseSheet
        start={{ name: own?.name ?? row.name, kind: own?.kind, muscles: own?.muscles ?? [] }} gymId={null}
        open={open && step === 'own'} onClose={() => goTo('main')} onFailedLate={() => {}}
        onSave={(exercise) => choose({ becomes: { to: 'own', ...exercise } })}
      />
    </>
  );
}

/** A workout in the file, or a body weight. */
function InFile({ row: { day, what }, isFirst }: { row: FileRow; isFirst: boolean }) {
  return (
    <View accessible style={[styles.row, !isFirst && styles.line]}>
      <Text size={15} colour="quiet">{day}</Text>
      <Text>{what}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
  inFile: { marginTop: -6 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  beside: { flex: 1 },
  best: { marginBottom: 4 },
  row: { paddingVertical: 7, borderTopWidth: 1.5, borderTopColor: 'transparent' },
  line: { borderTopColor: colours.line },
  parts: { gap: 10 },
  label: { marginTop: 6, marginBottom: 8 },
  unsure: { marginTop: 8 },
});
