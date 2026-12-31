import { useEffect, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { addMachine, closestTypes, machineTypes } from '../view/gymList';
import type { MachineType } from '../view/gymList';
import type { SameQuestion } from '../view/machines';
import { useApp } from './app';
import { Button, Press } from './Button';
import { Row } from './Card';
import { Field } from './Field';
import { LabelButton } from './LabelButton';
import { NewExerciseSheet } from './NewExerciseSheet';
import { useOnce } from './once';
import { SameMachineSheet } from './SameMachineSheet';
import { Search } from './Search';
import { Sheet } from './Sheet';
import { Text } from './Text';

/** How many types show at once. A search finds the others. */
const SHOWN = 5;

interface AddMachineSheetProps {
  gymId: string;
  /** What was typed in the search. */
  startName: string;
  open: boolean;
  onClose(): void;
  onAdded(name: string): void;
  onFailedLate(name: string): void;
}

export function AddMachineSheet({ gymId, startName, open, onClose, onAdded, onFailedLate }: AddMachineSheetProps) {
  const app = useApp();
  const { failed, refusal, isBusy, clear, once } = useOnce();
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [types, setTypes] = useState<MachineType[] | null>(null);
  const [type, setType] = useState<MachineType | null>(null);
  // Those that a photo of the label gave.
  const [likely, setLikely] = useState<MachineType[]>([]);
  // Once a type was chosen for a name that was there: only Add is left.
  const [isReady, setReady] = useState(false);
  const [isNewType, setNewType] = useState(false);
  const [question, setQuestion] = useState<SameQuestion | null>(null);
  const [different, setDifferent] = useState<string[]>([]);
  // The new name, when another one here has the first.
  const [apart, setApart] = useState<string | null>(null);

  const read = () => {
    clear();
    machineTypes(app.store).then(setTypes, () => setTypes([]));
  };
  useEffect(() => {
    if (!open) return;
    setName(startName);
    setText('');
    setType(null);
    setReady(false);
    setLikely([]);
    setNewType(false);
    setQuestion(null);
    setDifferent([]);
    setApart(null);
    read();
  }, [open]);

  const wanted = name.trim();
  const choose = (chosen: MachineType) => {
    setType(chosen);
    setReady(wanted !== '');
  };
  const close = () => { if (!isBusy()) onClose(); };
  const add = (answer: { same?: string; different?: string[] }) => {
    const called = apart === null ? wanted : apart.trim();
    if (!called || !type) return;
    once(async () => {
      const result = await addMachine(app.store, { name: called, exerciseId: type.id, gymId, renamed: apart !== null, ...answer });
      if ('id' in result) return onAdded(called);
      setDifferent(answer.different ?? []);
      setQuestion('ask' in result ? result.ask : null);
      if ('rename' in result) setApart(result.rename);
    });
  };

  if (question && type) {
    return (
      <SameMachineSheet
        exerciseId={type.id} question={question} open={open} failed={failed} onClose={close}
        onAnswer={(same) => add(same ? { same: question.machineId } : { different: [...different, question.machineId] })}
      />
    );
  }
  const notSaved = failed && <Text style={styles.failed}>{refusal ?? 'That was not saved. Try again.'}</Text>;
  if (apart !== null) {
    return (
      <Sheet name="another name" title="What do you call this one?" open={open} onClose={close}>
        <Field label="Name" value={apart} onChange={setApart} />
        <Text colour="quiet">There is a {wanted} here already. Another name tells them apart.</Text>
        {notSaved}
        <Button kind="main" text="Add" disabled={!apart.trim()} style={styles.add} onPress={() => add({ different })} />
      </Sheet>
    );
  }
  if (isNewType) {
    return (
      <NewExerciseSheet
        isType start={{ name: text.trim() || wanted, muscles: [] }} gymId={gymId} open={open} onClose={() => setNewType(false)}
        onAdded={(added) => {
          choose(added);
          read();
        }}
        onFailedLate={onFailedLate}
      />
    );
  }
  const closest = closestTypes(types ?? [], wanted, text);
  const found = (text ? closest : [...new Set([...likely, ...closest])]).slice(0, SHOWN);
  return (
    <Sheet name="add machine" title="Add a machine" open={open} onClose={close} atEnd={isReady}>
      <Field
        label="Name on the machine" value={name} focus={open && !startName && !type}
        onChange={(typed) => {
          setName(typed);
          setLikely([]);
        }}
      />
      <LabelButton
        types={types} open={open}
        onRead={(label) => {
          setName(label.name);
          setLikely(label.types);
          setText('');
          setType(null);
          setReady(false);
        }}
      />
      <Text size={15} colour="quiet" style={styles.label}>Type of machine</Text>
      {type ? <Row title={type.name} right={<Button kind="outline" text="Change" onPress={() => { setType(null); setReady(false); }} />} /> : (
        <>
          <View style={styles.search}><Search value={text} onChange={setText} placeholder="Search types" /></View>
          {found.map((one) => (
            <Press
              key={one.id}
              onPress={() => {
                Keyboard.dismiss();
                choose(one);
              }}
            >
              <Row title={one.name} />
            </Press>
          ))}
          <Row title="It is another type" onPress={() => setNewType(true)} />
        </>
      )}
      {notSaved}
      {(!wanted || !type) && <Text colour="quiet" style={styles.failed}>It needs a name and a type.</Text>}
      <Button kind="main" text="Add" disabled={!wanted || !type} style={styles.add} onPress={() => add({})} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: 6 },
  search: { flexDirection: 'row', marginBottom: 6 },
  failed: { marginTop: 14 },
  add: { marginTop: 18 },
});
