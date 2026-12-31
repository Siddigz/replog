import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { note as log } from '../device/trace';
import { nextReps, nextRest, nextStep, readExerciseSettings, saveExerciseSettings } from '../view/exerciseSettings';
import type { ExerciseChanges, ExerciseSettings, SettingsOf } from '../view/exerciseSettings';
import { addedText, undoEmptyWeight } from '../view/emptyWeight';
import { wordsAt } from '../view/gyms';
import { bringBack } from '../view/joining';
import { UNNAMED } from '../view/machines';
import { KINDS, capital, kindText } from '../view/names';
import { formatNumber } from '../view/numbers';
import { bringBackExercise } from '../view/ownExercise';
import { useApp } from './app';
import { Button } from './Button';
import { Row } from './Card';
import { Choices } from './Choices';
import { hiddenAt, joinedWith } from './done';
import type { Done } from './done';
import { EmptyWeight } from './EmptyWeight';
import { Field } from './Field';
import { MergeSheet } from './MergeSheet';
import { OwnExerciseSheet } from './OwnExerciseSheet';
import { Sheet } from './Sheet';
import { StepRow } from './Stepper';
import { Switch } from './Switch';
import { Text } from './Text';
import { Units } from './Units';

type Page = 'all' | 'empty' | 'kind' | 'join' | 'delete' | 'own';

interface ExerciseSettingsSheetProps extends SettingsOf {
  title: string;
  open: boolean;
  /** Only the name, muscles and deleting of an exercise that the owner added. */
  onlyOwn?: boolean;
  onClose(): void;
  /** The machine to go on with, after a setting added it or it was joined with another one. */
  onMachine(id: string): void;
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
  const [shown, setShown] = useState<ExerciseSettings | null>(null);
  // Read for this opening. Without it the next one would first show the last one for a moment.
  const [isRead, setRead] = useState(false);
  const latest = useRef<ExerciseSettings | null>(null);
  const [name, setName] = useState('');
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

  const show = (settings: ExerciseSettings) => {
    latest.current = settings;
    setShown(settings);
  };
  const of = () => ({ exerciseId, machineId: machine.current, gymId });

  const save = async (changes: ExerciseChanges) => {
    try {
      const { machineId: id, added } = await saveExerciseSettings(app.store, of(), changes);
      if (id !== null && id !== machine.current) {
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
    const saved = await readExerciseSettings(app.store, of()).catch(() => null);
    if (saved && waiting.current === 0) show(saved);
  };
  const change = (changes: ExerciseChanges) => {
    if (!latest.current) return;
    setProblem(null);
    show({ ...latest.current, ...changes });
    waiting.current++;
    saving.current = saving.current.then(() => save(changes));
  };

  const keepTyped = () => {
    const now = latest.current;
    if (!now) return;
    const typed = name.trim();
    // A machine keeps its name when it is emptied.
    if (!typed) setName(now.name ?? '');
    const changes = {
      ...(now.onMachine && typed && typed !== now.name && { name: typed }), ...(note.trim() !== now.note && { note: note.trim() }),
    };
    if (Object.keys(changes).length > 0) change(changes);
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
    setRead(false);
    setPage(onlyOwn ? 'own' : 'all');
    setProblem(null);
    log({ what: 'sheet', name: 'exercise settings', step: 'reads' });
    // Something typed the last time can still be on its way.
    saving.current.then(() => readExerciseSettings(app.store, of())).then((settings) => {
      log({ what: 'sheet', name: 'exercise settings', step: 'was read' });
      if (!current) return;
      show(settings);
      setRead(true);
      setName(settings.name ?? '');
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

  const { unit, step, plates, emptyWeight, onMachine: hasMachine, gymName } = shown;
  const isTimed = shown.measure === 'time';
  const failed = problem === 'save' && <Text style={styles.space}>That was not saved. Try again.</Text>;

  if (page === 'kind') {
    return (
      <Sheet name="exercise kind" title="Kind of exercise" subtitle={title} open={open} onClose={onClose}>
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
        exerciseId={exerciseId} start={{ name: shown.exerciseName, muscles: shown.muscles }} own={shown.own} sets={shown.sets} open={open}
        onClose={onClose} onSaved={onClose}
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
  const hide = () => {
    if (isHiding.current || gymId === null || gymName === null) return;
    isHiding.current = true;
    keepTyped();
    saving.current.then(() => app.store.hideAt(exerciseId, machine.current, gymId))
      .then((rows) => onDone(hiddenAt(app, title, gymName, rows), true), () => setProblem('save'))
      .finally(() => { isHiding.current = false; });
  };

  const place = [shown.name && shown.name !== shown.exerciseName ? shown.exerciseName : '', gymName ? `at ${gymName}` : ''];
  return (
    <Sheet
      name="exercise settings"
      title={title} subtitle={hasMachine ? capital(place.filter(Boolean).join(' ')) || undefined : undefined} open={open} onClose={onClose}
    >
      <View style={styles.first}>
        <Row title={shown.own ? 'Exercise' : 'Name of the exercise'} value={shown.exerciseName} onPress={() => openPage('own')} />
      </View>
      {hasMachine && <Field label="Name on the machine" value={name} onChange={setName} onLeave={keepTyped} />}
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
      {gymName && machineId !== UNNAMED && (
        <Row title={wordsAt(gymId).notHere} onPress={hide} />
      )}
      {hasMachine && machineId !== null && machineId !== UNNAMED && (
        <>
          <Row title="Join with another machine" onPress={() => openPage('join')} />
          <Row title="Delete this machine" onPress={() => openPage('delete')} />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  first: { marginTop: -12, marginBottom: 10 },
  space: { marginBottom: 14 },
  explain: { marginTop: 14 },
});
