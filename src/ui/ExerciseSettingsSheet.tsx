import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Unit } from '../core/types';
import { nextReps, nextRest, nextStep, readExerciseSettings, saveExerciseSettings } from '../view/exerciseSettings';
import type { ExerciseChanges, ExerciseSettings, SettingsOf } from '../view/exerciseSettings';
import { addedText, undoEmptyWeight } from '../view/emptyWeight';
import { bringBack } from '../view/joining';
import { UNNAMED } from '../view/machines';
import { KINDS, capital } from '../view/names';
import { formatNumber } from '../view/numbers';
import { bringBackExercise } from '../view/ownExercise';
import { useApp } from './app';
import { Button, Press } from './Button';
import { Row } from './Card';
import { hiddenAt, joinedWith } from './done';
import type { Done } from './done';
import { EmptyWeight } from './EmptyWeight';
import { Field } from './Field';
import { Icon } from './Icon';
import { MergeSheet } from './MergeSheet';
import { OwnExerciseSheet } from './OwnExerciseSheet';
import { Sheet } from './Sheet';
import { StepRow } from './Stepper';
import { Switch } from './Switch';
import { Text } from './Text';
import { colours } from './theme';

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
      leave.current();
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    let current = true;
    machine.current = machineId;
    latest.current = null;
    setShown(null);
    setPage(onlyOwn ? 'own' : 'all');
    setProblem(null);
    // Something typed the last time can still be on its way.
    saving.current.then(() => readExerciseSettings(app.store, of())).then((settings) => {
      if (!current) return;
      show(settings);
      setName(settings.name ?? '');
      setNote(settings.note);
    }, () => { if (current) setProblem('read'); });
    return () => { current = false; };
    // Not when the machine changes, since that is this sheet adding it.
  }, [open, attempt, app]);

  if (problem === 'read' || !shown) {
    return (
      <Sheet title={title} open={open && problem === 'read'} onClose={onClose}>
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
      <Sheet title="Kind of exercise" subtitle={title} open={open} onClose={onClose}>
        {KINDS.map(({ key, text }) => (
          <Press
            key={key} accessibilityState={{ selected: key === shown.kind }}
            onPress={() => {
              if (key !== shown.kind) change({ kind: key });
              setPage('all');
            }}
          >
            <Row title={text} right={key === shown.kind && <Icon name="tick" />} />
          </Press>
        ))}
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
        exerciseId={exerciseId} start={{ name: shown.exerciseName, muscles: shown.muscles }} sets={shown.sets} open={open}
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
      title={title} subtitle={hasMachine ? capital(place.filter(Boolean).join(' ')) || undefined : undefined} open={open} onClose={onClose}
    >
      {hasMachine && <Field label="Name on the machine" value={name} onChange={setName} onLeave={keepTyped} />}
      <Field label="Note" value={note} onChange={setNote} onLeave={keepTyped} multiline />
      {failed}
      <StepRow
        title="Rest" value={`${shown.rest} s`}
        onLess={() => change({ rest: nextRest(latest.current!.rest, -1, shown.usualRest) })}
        onMore={() => change({ rest: nextRest(latest.current!.rest, 1, shown.usualRest) })}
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
            <Row title="Weight unit" right={<Units unit={unit} onChoose={(chosen) => { if (chosen !== unit) change({ unit: chosen }); }} />} />
          )}
          <Row title="Show plates to load" right={<Switch label="Show plates to load" on={plates} onChange={(on) => change({ plates: on })} />} />
          {/* A bar weighs what it weighs. */}
          {plates && shown.kind !== 'barbell' && (
            <Row title="Weight with no plates on" value={`${formatNumber(emptyWeight)} ${unit}`} onPress={() => setPage('empty')} />
          )}
        </>
      )}
      {shown.canChangeKind && !isTimed && (
        <Row title="Kind of exercise" value={KINDS.find(({ key }) => key === shown.kind)!.text} onPress={() => setPage('kind')} />
      )}
      {gymName && machineId !== UNNAMED && (
        <Row title="Not at this gym" onPress={hide} />
      )}
      {hasMachine && machineId !== null && machineId !== UNNAMED && (
        <>
          <Row title="Join with another machine" onPress={() => openPage('join')} />
          <Row title="Delete this machine" onPress={() => openPage('delete')} />
        </>
      )}
      {shown.own && <Row title="Exercise" value={shown.exerciseName} onPress={() => openPage('own')} />}
    </Sheet>
  );
}

function Units({ unit, onChoose }: { unit: Unit; onChoose(unit: Unit): void }) {
  return (
    <View style={styles.units}>
      {(['lb', 'kg'] as const).map((one) => (
        <Press
          key={one} onPress={() => onChoose(one)} accessibilityState={{ selected: one === unit }}
          style={[styles.unit, one === unit && styles.chosen]}
        >
          <Text kind="strong" colour={one === unit ? 'background' : 'text'}>{one}</Text>
        </Press>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  space: { marginBottom: 14 },
  explain: { marginTop: 14 },
  units: { flexDirection: 'row', gap: 6 },
  unit: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colours.button },
  chosen: { backgroundColor: colours.text },
});
