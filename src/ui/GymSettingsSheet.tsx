import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { isHome } from '../core/home';
import { bringBackGym, deleteGym, renameGym } from '../view/gyms';
import { bringBack, deletedMachines } from '../view/joining';
import type { JoinOption } from '../view/joining';
import { Refused } from '../view/refused';
import { useApp } from './app';
import { Button } from './Button';
import { Row } from './Card';
import type { Done } from './done';
import { Field } from './Field';
import { useOnce } from './once';
import { Sheet } from './Sheet';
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
  const [page, setPage] = useState<'all' | 'deleted' | 'delete'>('all');
  const [isPlaceAsked, setPlaceAsked] = useState(false);
  // Null when they could not be read.
  const [gone, setGone] = useState<JoinOption[] | null>([]);
  const isOpen = useRef(false);
  const isLeaving = useRef(false);

  const read = () => deletedMachines(app.store).then(setGone, () => setGone(null));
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
    setPlaceAsked(false);
    clear();
    void read();
    return () => {
      isOpen.current = false;
      leave.current();
    };
  }, [open]);

  const close = () => { if (!isBusy()) onClose(); };
  const show = (next: 'all' | 'deleted' | 'delete') => {
    if (page === 'all') keepName();
    clear();
    setPage(next);
  };
  const notDone = failed && <Text style={styles.space}>{refusal ?? 'That did not work. Try again.'}</Text>;

  if (page === 'deleted') {
    return (
      <Sheet title="Deleted machines" open={open} onClose={close}>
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
      <Sheet title={`Delete ${saved}?`} open={open} onClose={close}>
        <Text>Your workouts there and the sets on its machines are kept.</Text>
        <View style={styles.answers}>
          {notDone}
          <Button
            kind="main" text="Delete"
            onPress={() => once(async () => {
              isLeaving.current = true;
              try {
                await deleteGym(app.store, gymId, Date.now());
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
    <Sheet title={saved} open={open} onClose={close}>
      {!isHome(gymId) && (
        <>
          <Field label="Name" value={name} onChange={setName} onLeave={keepName} />
          {problem && <Text style={styles.space}>{problem}</Text>}
          <Row title="Save this place" detail={isPlaceAsked ? 'Comes with the next update' : undefined} onPress={() => setPlaceAsked(true)} />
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
