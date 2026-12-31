import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { answerRight, answersFrom, searchLibrary } from '../view/review';
import type { Answers, LibraryExercise, Reviewed } from '../view/review';
import { Button } from './Button';
import { Choices } from './Choices';
import { ExerciseRow } from './ExerciseRow';
import { NewExerciseSheet } from './NewExerciseSheet';
import { Search } from './Search';
import { Sheet } from './Sheet';
import { useStill } from './still';
import { Text } from './Text';

interface ReviewSheetProps {
  /** It stays while the sheet closes. */
  row: Reviewed | null;
  library: LibraryExercise[];
  open: boolean;
  onClose(): void;
  onAnswer(change: (answers: Answers) => Answers): void;
}

/** More are found by typing. */
const SHOWN = 20;

/** What an exercise of the file becomes. */
export function ReviewSheet({ row, library, open, onClose, onAnswer }: ReviewSheetProps) {
  const [step, setStep] = useState<'main' | 'choose' | 'own'>('main');
  const still = useStill();
  const [text, setText] = useState('');
  useEffect(() => {
    if (!open) return;
    still.hold();
    setStep('main');
    setText('');
  }, [open, row?.key]);
  const found = useMemo(() => (row && step === 'choose' ? searchLibrary(library, row, text) : []), [library, row, step, text]);
  if (!row) return null;

  const { becomes, sameAs } = row;
  const answer = (change: Parameters<typeof answersFrom>[2]) => onAnswer((answers) => answersFrom(answers, row, change));
  const end = (change: Parameters<typeof answersFrom>[2]) => {
    answer(change);
    onClose();
  };
  const own = becomes?.to === 'own' ? becomes : null;
  const goTo = (next: typeof step) => {
    still.hold();
    setStep(next);
  };
  return (
    <>
      <Sheet name="review" title={row.title} subtitle={row.detail} open={open && step !== 'own'} onClose={onClose}>
        {step === 'choose' ? (
          <View style={styles.parts} {...still.catcher}>
            <Search value={text} onChange={setText} placeholder="Search exercises" />
            {found.slice(0, SHOWN).map(({ id, name }) => (
              <ExerciseRow key={id} exerciseId={id} title={name} lines={[]} onPress={() => end({ becomes: { to: 'library', exerciseId: id } })} />
            ))}
            {found.length === 0 && <Text colour="quiet">Nothing found. Only exercises measured the same way are listed.</Text>}
            {found.length > SHOWN && <Text colour="quiet">Type a part of the name to see others.</Text>}
            <Button kind="other" text="Back" onPress={() => goTo('main')} />
          </View>
        ) : (
          <View style={styles.parts} {...still.catcher}>
            <Text size={19}>{row.text}</Text>
            {row.help && <Text colour="gold">{row.help}</Text>}
            {row.notKept && <Text colour="gold">{row.notKept}</Text>}
            {sameAs.length > 0 && <Text colour="quiet">{`One history with ${sameAs.join(', ')} in your file`}</Text>}
            {becomes?.to !== 'skip' && (
              <View>
                <Text size={15} colour="quiet" style={styles.label}>Done at</Text>
                <Choices
                  options={[{ key: 'gym', text: 'Gym' }, { key: 'home', text: 'Home' }]} chosen={[row.home ? 'home' : 'gym']}
                  onChoose={(key) => answer({ home: key === 'home' })}
                />
              </View>
            )}
            {row.isOpen && becomes && (
              <Button
                kind="main" text="This is right"
                onPress={() => {
                  onAnswer((answers) => answerRight(answers, row));
                  onClose();
                }}
              />
            )}
            <Button kind="other" text={becomes?.to === 'library' ? 'Choose another exercise' : 'Choose an exercise'} onPress={() => goTo('choose')} />
            <Button kind="other" text={own ? 'Change your own' : 'Add as my own'} onPress={() => goTo('own')} />
            {becomes?.to !== 'skip' && <Button kind="other" text="Leave it out" onPress={() => end({ becomes: { to: 'skip' } })} />}
          </View>
        )}
      </Sheet>
      <NewExerciseSheet
        start={{ name: own?.name ?? row.name, kind: own?.kind, muscles: own?.muscles ?? [] }} gymId={null}
        open={open && step === 'own'} onClose={() => goTo('main')} onFailedLate={() => {}}
        onSave={(exercise) => end({ becomes: { to: 'own', ...exercise } })}
      />
    </>
  );
}

const styles = StyleSheet.create({
  parts: { gap: 10 },
  label: { marginTop: 6, marginBottom: 8 },
});
