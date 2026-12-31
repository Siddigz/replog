import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { isHome } from '../core/home';
import { forgetPlace, hasPlace } from '../view/arrival';
import { bringBackGym, deleteGym, renameGym } from '../view/gyms';
import { bringBack, deletedMachines } from '../view/joining';
import type { JoinOption } from '../view/joining';
import { Refused } from '../view/refused';
import { useApp } from './app';
import { arrivalProblem, savePlaceHere } from './arrival';
import type { PlaceProblem } from './arrival';
import { Button } from './Button';
import { Row } from './Card';
import type { Done } from './done';
import { Field } from './Field';
import { useOnce } from './once';
import { Sheet, sheets } from './Sheet';
import { Text } from './Text';

interface GymSettingsSheetProps {
  gymId: string;
  name: string;
  open: boolean;
  onClose(): void;
  onDeleted(done: Done): void;
  /** For a name that could not be saved after the sheet was closed, with the reason. */
  onFailedLate(text: string): void;
}

/** The name is saved when its field or the sheet is left. Home has no name to change and cannot be deleted. */
export function GymSettingsSheet({ gymId, name: saved, open, onClose, onDeleted, onFailedLate }: GymSettingsSheetProps) {
  const app = useApp();
  const { failed, refusal, isBusy, clear, once } = useOnce();
  const [name, setName] = useState(saved);
  const [problem, setProblem] = useState<string | null>(null);
  const [page, setPage] = useState<'all' | 'place' | 'deleted' | 'delete'>('all');
  // Null until it was read.
  const [isPlaced, setPlaced] = useState<boolean | null>(null);
  const [isLocating, setLocating] = useState(false);
  const [placeProblem, setPlaceProblem] = useState<PlaceProblem | null>(null);
  // Null when they could not be read.
  const [gone, setGone] = useState<JoinOption[] | null>([]);
  const isOpen = useRef(false);
  const isLeaving = useRef(false);

  const read = () => deletedMachines(app.store).then(setGone, () => setGone(null));
  const readPlaced = () => hasPlace(app.store, gymId).then(setPlaced, () => setPlaced(null));
  const place = async () => {
    if (isLocating) return;
    setLocating(true);
    setPlaceProblem(null);
    const failure = await savePlaceHere(app, gymId);
    await readPlaced();
    setLocating(false);
    setPlaceProblem(failure);
    if (failure) sheets.failed();
  };
  const keepName = () => {
    const wanted = name.trim();
    if (!wanted) setName(saved);
    if (!wanted || wanted === saved || isLeaving.current) return;
    setProblem(null);
    renameGym(app.store, gymId, wanted).catch((error: unknown) => {
      const text = error instanceof Refused ? `${error.message}.` : 'The name was not saved. Try again.';
      if (isOpen.current) setProblem(text);
      else onFailedLate(text);
    });
  };
  const leave = useRef(keepName);
  useEffect(() => { leave.current = keepName; });
  useEffect(() => {
    if (!open) return;
    isOpen.current = true;
    isLeaving.current = false;
    setName(saved);
    setProblem(null);
    setPage('all');
    setPlaceProblem(null);
    void readPlaced();
    clear();
    void read();
    return () => {
      isOpen.current = false;
      leave.current();
    };
  }, [open]);

  // While the place is being saved too, so that a failure is seen.
  const close = () => { if (!isBusy() && !isLocating) onClose(); };
  const show = (next: 'all' | 'place' | 'deleted' | 'delete') => {
    if (page === 'all') keepName();
    clear();
    setPage(next);
  };
  const notDone = failed && <Text style={styles.space}>{refusal ?? 'That did not work. Try again.'}</Text>;

  if (page === 'place') {
    return (
      <Sheet name="gym place" title={`Where ${saved} is`} open={open} onClose={close}>
        <Text>
          {isPlaced ? 'Saved. RepLog chooses this gym when you open the app there.' : 'Save it while you’re there. RepLog then chooses this gym when you open the app there.'}
        </Text>
        <View style={styles.answers}>
          {placeProblem && <Text>{placeProblem.text}</Text>}
          {notDone}
          <Button
            kind={isPlaced ? 'other' : 'main'} text={isLocating ? 'Finding you' : isPlaced ? 'Save it again, I’m there now' : 'I’m there now'}
            disabled={isLocating} onPress={() => { void place(); }}
          />
          {placeProblem?.inSettings && (
            <Button kind="other" text="Open the phone’s settings" onPress={() => { void Linking.openSettings(); }} />
          )}
          {isPlaced && !isLocating && (
            <Button
              kind="other" text="Forget where it is"
              onPress={() => once(async () => {
                await forgetPlace(app.store, gymId);
                await readPlaced();
              })}
            />
          )}
        </View>
        <Text colour="quiet">Your location is only read while RepLog is open, and stays with your workouts.</Text>
      </Sheet>
    );
  }
  if (page === 'deleted') {
    return (
      <Sheet name="deleted machines" title="Deleted machines" open={open} onClose={close}>
        {notDone}
        {gone?.map(({ id, name: title, detail }) => (
          <Row
            key={id} title={title} detail={detail ?? undefined}
            right={(
              <Button
                kind="outline" text="Bring back"
                onPress={() => once(async () => {
                  await bringBack(app.store, id);
                  await read();
                })}
              />
            )}
          />
        ))}
        {gone?.length === 0 && <Text>There are none.</Text>}
        {!gone && <Button kind="main" text="Try again" onPress={() => { void read(); }} />}
      </Sheet>
    );
  }
  if (page === 'delete') {
    return (
      <Sheet name="delete gym" title={`Delete ${saved}?`} open={open} onClose={close}>
        <Text>Your workouts there and the sets on its machines are kept.</Text>
        <View style={styles.answers}>
          {notDone}
          <Button
            kind="main" text="Delete"
            onPress={() => once(async () => {
              isLeaving.current = true;
              try {
                await deleteGym(app.store, gymId, app.now());
              } catch (error) {
                isLeaving.current = false;
                throw error;
              }
              onDeleted({ text: `${saved} deleted`, undo: () => bringBackGym(app.store, gymId) });
            })}
          />
          <Button kind="other" text="Keep it" onPress={() => show('all')} />
        </View>
        <Text colour="quiet">You can undo it right after, but not later.</Text>
      </Sheet>
    );
  }
  return (
    <Sheet name="gym settings" title={saved} open={open} onClose={close}>
      {!isHome(gymId) && (
        <>
          <Field label="Name" value={name} onChange={setName} onLeave={keepName} />
          {problem && <Text style={styles.space}>{problem}</Text>}
          <Row
            title="Where this gym is" value={isPlaced === null ? undefined : isPlaced ? 'Saved' : 'Not saved'}
            onPress={() => {
              show('place');
              // Before a place is saved, the permission was not asked for yet.
              if (isPlaced) void arrivalProblem().then(setPlaceProblem);
            }}
          />
        </>
      )}
      <Row title="Deleted machines" value={gone ? `${gone.length}` : undefined} onPress={() => show('deleted')} />
      {!isHome(gymId) && <Row title="Delete this gym" onPress={() => show('delete')} />}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  space: { marginBottom: 14 },
  answers: { gap: 10, marginTop: 20, marginBottom: 14 },
});
