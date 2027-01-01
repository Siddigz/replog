import { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { note as log } from '../device/trace';
import { nextReps, nextRest, nextStep, readExerciseSettings, saveExerciseSettings } from '../view/exerciseSettings';
import type { ExerciseChanges, ExerciseSettings, Saved, SettingsOf } from '../view/exerciseSettings';
import { addedText, undoEmptyWeight } from '../view/emptyWeight';
import { bringBack } from '../view/joining';
import { UNNAMED } from '../view/machines';
import { KINDS, capital, kindText } from '../view/names';
import { formatNumber } from '../view/numbers';
import { bringBackExercise } from '../view/ownExercise';
import { newBefore, placesText, readPlaces, switchPlace } from '../view/places';
import type { Before, Places } from '../view/places';
import { useApp } from './app';
import { Button } from './Button';
import { Row } from './Card';
import { Choices } from './Choices';
import { hiddenAt, joinedWith } from './done';
import type { Done } from './done';
import { EmptyWeight } from './EmptyWeight';
import { Field } from './Field';
import { GymSwitches } from './GymSwitches';
import { MergeSheet } from './MergeSheet';
import { OwnExerciseSheet } from './OwnExerciseSheet';
import { Sheet } from './Sheet';
import { StepRow } from './Stepper';
import { Switch } from './Switch';
import { Text } from './Text';
import { Units } from './Units';

/** With more places than this they get a page of their own. */
const MOST_SWITCHES = 4;

type Shown = ExerciseSettings & { places: Places };
type Page = 'all' | 'empty' | 'gyms' | 'kind' | 'join' | 'delete' | 'own';

interface ExerciseSettingsSheetProps extends SettingsOf {
  title: string;
  open: boolean;
  /** Only the name of the exercise, and for one that the owner added its muscles and deleting it. */
  onlyOwn?: boolean;
  onClose(): void;
  /** The machine to go on with, after a setting added it, a switch chose it or it was joined with another one. Null for none again. */
  onMachine(id: string | null): void;
  /** To close this and tell what was done. `isGone` is for a machine or exercise that is not here any more. */
  onDone(done: Done, isGone: boolean): void;
  /** For something typed that could not be saved after the sheet was closed. */
  onFailedLate(): void;
}

/** Every change is saved at once. What is typed is saved when the field or the sheet is left. */
export function ExerciseSettingsSheet(
  { exerciseId, machineId, gymId, title, open, onlyOwn = false, onClose, onMachine, onDone, onFailedLate }: ExerciseSettingsSheetProps,
) {
  const app = useApp();
  // What is on screen, which can be ahead of what is saved.
  const [shown, setShown] = useState<Shown | null>(null);
  // Read for this opening. Without it the next one would first show the last one for a moment.
  const [isRead, setRead] = useState(false);
  const latest = useRef<Shown | null>(null);
  const [note, setNote] = useState('');
  const [page, setPage] = useState<Page>('all');
  const [problem, setProblem] = useState<'read' | 'save' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const isOpen = useRef(false);
  const machine = useRef(machineId);
  // One after the other, since the first can add the machine that the next ones are for.
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  const isHiding = useRef(false);
  // Since this opening, so that a slip can be put right.
  const switchedOn = useRef(new Set<string>());
  const before = useRef<Before>(newBefore(machineId));

  const show = (settings: Shown) => {
    latest.current = settings;
    setShown(settings);
  };
  const of = () => ({ exerciseId, machineId: machine.current, gymId });

  const read = async (): Promise<Shown> => {
    const [settings, places] = await Promise.all([readExerciseSettings(app.store, of()), readPlaces(app.store, of())]);
    return { ...settings, places };
  };

  const save = async (work: () => Promise<Pick<Saved, 'machineId'> & Partial<Saved>>) => {
    try {
      const { machineId: id, added } = await work();
      // Another one that was picked but not added yet stays picked.
      if (id !== machine.current && !(id === null && machine.current === UNNAMED)) {
        machine.current = id;
        onMachine(id);
      }
      if (added) onDone({ text: addedText(added), undo: () => undoEmptyWeight(app.store, added) }, false);
    } catch {
      if (isOpen.current) setProblem('save');
      else onFailedLate();
    }
    waiting.current--;
    // Read again only after the last one, or an earlier number would come back for a moment.
    if (waiting.current > 0) return;
    const saved = await read().catch(() => null);
    if (saved && waiting.current === 0) show(saved);
  };
  const begin = (now: Shown, work: Parameters<typeof save>[0]) => {
    setProblem(null);
    show(now);
    waiting.current++;
    saving.current = saving.current.then(() => save(work));
  };
  const change = (changes: ExerciseChanges) => {
    if (latest.current) begin({ ...latest.current, ...changes }, () => saveExerciseSettings(app.store, of(), changes));
  };

  const keepTyped = () => {
    const now = latest.current;
    if (!now) return;
    if (note.trim() !== now.note) change({ note: note.trim() });
  };
  const leave = useRef(keepTyped);
  useEffect(() => { leave.current = keepTyped; });

  useEffect(() => {
    if (!open) return;
    isOpen.current = true;
    return () => {
      isOpen.current = false;
      setRead(false);
      setProblem(null);
      leave.current();
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    let current = true;
    machine.current = machineId;
    latest.current = null;
    switchedOn.current = new Set();
    before.current = newBefore(machineId);
    setRead(false);
    setPage(onlyOwn ? 'own' : 'all');
    setProblem(null);
    log({ what: 'sheet', name: 'exercise settings', step: 'reads' });
    // Something typed the last time can still be on its way.
    saving.current.then(read).then((settings) => {
      log({ what: 'sheet', name: 'exercise settings', step: 'was read' });
      if (!current) return;
      show(settings);
      setRead(true);
      setNote(settings.note);
    }, () => {
      log({ what: 'sheet', name: 'exercise settings', step: 'was not read' });
      if (current) setProblem('read');
    });
    return () => { current = false; };
    // Not when the machine changes, since that is this sheet adding it.
  }, [open, attempt, app]);

  if (problem === 'read' || !isRead || !shown) {
    return (
      <Sheet name="exercise settings unread" title={title} open={open && problem === 'read'} onClose={onClose}>
        <Text style={styles.space}>The settings could not be read.</Text>
        <Button kind="main" text="Try again" onPress={() => setAttempt(attempt + 1)} />
      </Sheet>
    );
  }

  const { unit, step, plates, emptyWeight, onMachine: hasMachine, gymName, places } = shown;
  const isTimed = shown.measure === 'time';
  const failed = problem === 'save' && <Text style={styles.space}>That was not saved. Try again.</Text>;

  if (page === 'kind') {
    return (
      <Sheet name="exercise kind" title="Kind of exercise" subtitle={title} open={open} onClose={onClose} onBack={() => setPage('all')}>
        <Choices
          options={KINDS} chosen={[shown.kind]}
          onChoose={(kind) => {
            if (kind !== shown.kind) change({ kind });
            setPage('all');
          }}
        />
        <Text colour="quiet" style={styles.explain}>After the first set it stays as it is.</Text>
      </Sheet>
    );
  }
  if (page === 'empty') {
    return (
      <EmptyWeight
        title={title} settings={shown} open={open} onClose={onClose}
        onSave={(changes) => {
          change(changes);
          setPage('all');
        }}
      />
    );
  }

  if (page === 'own') {
    return (
      <OwnExerciseSheet
        of={of()} start={{ name: shown.exerciseName, muscles: shown.muscles, machineName: shown.name ?? '' }}
        own={shown.own} onMachine={shown.onMachine && !onlyOwn} sets={shown.sets} open={open} onClose={onClose}
        onSaved={(id) => {
          if (id !== null && id !== machine.current) onMachine(id);
          onClose();
        }}
        onDeleted={() => onDone({ text: `${shown.exerciseName} deleted`, undo: () => bringBackExercise(app.store, exerciseId) }, true)}
      />
    );
  }
  const id = machine.current;
  if ((page === 'join' || page === 'delete') && id !== null) {
    return (
      <MergeSheet
        machineId={id} title={title} deletes={page === 'delete'} sets={shown.machineSets} open={open} onClose={onClose}
        onJoined={(joined) => {
          const done = joinedWith(app, joined, onMachine);
          onMachine(joined.machineId);
          if (done) onDone(done, false);
          else onClose();
        }}
        onDeleted={() => onDone({ text: `${title} deleted`, undo: () => bringBack(app.store, id) }, true)}
      />
    );
  }

  // What was typed is saved first, and only then is it known which machine this is.
  const openPage = (next: Page) => {
    keepTyped();
    void saving.current.then(() => setPage(next));
  };
  // The screen behind this is about the exercise at this gym, so it closes too.
  const hide = () => {
    if (isHiding.current || gymId === null || gymName === null) return;
    isHiding.current = true;
    keepTyped();
    saving.current.then(() => switchPlace(app.store, of(), gymId, false))
      .then(({ hidden }) => onDone(hiddenAt(app, title, gymName, hidden), true), () => setProblem('save'))
      .finally(() => { isHiding.current = false; });
  };
  const switchAt = (id: string, on: boolean) => {
    if (id === gymId && !on && !switchedOn.current.has(id)) return hide();
    const now = latest.current;
    if (!now || isHiding.current) return;
    if (on) switchedOn.current.add(id);
    else switchedOn.current.delete(id);
    const all = now.places.all.map((place) => (place.id === id ? { ...place, on } : place));
    begin({ ...now, places: { all, isAnywhere: false } }, () => switchPlace(app.store, of(), id, on, before.current));
  };
  if (page === 'gyms') {
    return (
      <Sheet name="exercise gyms" title="Gyms" subtitle={title} open={open} onClose={onClose} onBack={() => setPage('all')}>
        {failed}
        <GymSwitches places={places} onSwitch={switchAt} />
        <Button kind="other" text="Back" style={styles.back} onPress={() => setPage('all')} />
      </Sheet>
    );
  }

  const place = [shown.name && shown.name !== shown.exerciseName ? shown.exerciseName : '', gymName ? `at ${gymName}` : ''];
  return (
    <Sheet
      name="exercise settings"
      title={title} subtitle={hasMachine ? capital(place.filter(Boolean).join(' ')) || undefined : undefined}
      onRename={() => openPage('own')} open={open} onClose={onClose}
    >
      <Field label="Note" value={note} onChange={setNote} onLeave={keepTyped} multiline />
      {failed}
      <StepRow
        title="Rest" value={`${shown.rest} s`}
        onLess={() => change({ rest: nextRest(latest.current!.rest, -1) })}
        onMore={() => change({ rest: nextRest(latest.current!.rest, 1) })}
      />
      {!isTimed && (
        <>
          <StepRow
            title="Reps to aim for" value={`${shown.reps.min} to ${shown.reps.max}`}
            onLess={() => change({ reps: nextReps(latest.current!.reps, -1) })}
            onMore={() => change({ reps: nextReps(latest.current!.reps, 1) })}
          />
          <StepRow
            title="Weight goes up by" value={`${formatNumber(step)} ${unit}`}
            onLess={() => change({ step: nextStep(latest.current!.step, -1, unit) })}
            onMore={() => change({ step: nextStep(latest.current!.step, 1, unit) })}
          />
          {hasMachine && (
            <Row title="Weight unit" right={<Units unit={unit} onChoose={(chosen) => change({ unit: chosen })} />} />
          )}
          <Row title="Show plates to load" right={<Switch label="Show plates to load" on={plates} onChange={(on) => change({ plates: on })} />} />
          {(shown.canSetBar || (plates && shown.kind !== 'barbell')) && (
            <Row
              title={shown.canSetBar ? 'Weight of the bar' : 'Weight with no plates on'}
              value={`${formatNumber(emptyWeight)} ${unit}`} onPress={() => setPage('empty')}
            />
          )}
        </>
      )}
      {shown.canChangeKind && !isTimed && (
        <Row title="Kind of exercise" value={kindText(shown.kind)} onPress={() => setPage('kind')} />
      )}
      {places.all.length > MOST_SWITCHES && <Row title="Gyms" value={placesText(places)} onPress={() => openPage('gyms')} />}
      {hasMachine && machineId !== null && machineId !== UNNAMED && (
        <>
          <Row title="Join with another machine" onPress={() => openPage('join')} />
          <Row title="Delete this machine" onPress={() => openPage('delete')} />
        </>
      )}
      {places.all.length > 0 && places.all.length <= MOST_SWITCHES && (
        <>
          <Text size={15} colour="quiet" style={styles.gyms}>Gyms</Text>
          <GymSwitches places={places} onSwitch={switchAt} />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  space: { marginBottom: 14 },
  explain: { marginTop: 14 },
  gyms: { marginTop: 18, marginBottom: 6 },
  back: { marginTop: 14 },
});
