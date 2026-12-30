import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { addMachine, closestTypes, machineTypes } from '../view/gymList';
import type { MachineType } from '../view/gymList';
import type { SameQuestion } from '../view/machines';
import { useApp } from './app';
import { Button, Press } from './Button';
import { Row } from './Card';
import { Field } from './Field';
import { Icon } from './Icon';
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
  const { failed, isBusy, clear, once } = useOnce();
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [types, setTypes] = useState<MachineType[] | null>(null);
  const [type, setType] = useState<MachineType | null>(null);
  const [isNewType, setNewType] = useState(false);
  const [question, setQuestion] = useState<SameQuestion | null>(null);
  const [different, setDifferent] = useState<string[]>([]);

  const read = () => {
    clear();
    machineTypes(app.store).then(setTypes, () => setTypes([]));
  };
  useEffect(() => {
    if (!open) return;
    setName(startName);
    setText('');
    setType(null);
    setNewType(false);
    setQuestion(null);
    setDifferent([]);
    read();
  }, [open]);

  const wanted = name.trim();
  const close = () => { if (!isBusy()) onClose(); };
  const add = (answer: { same?: string; different?: string[] }) => {
    if (!wanted || !type) return;
    once(async () => {
      const result = await addMachine(app.store, { name: wanted, exerciseId: type.id, gymId, ...answer });
      if ('ask' in result) {
        setDifferent(answer.different ?? []);
        setQuestion(result.ask);
      } else onAdded(wanted);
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
  if (isNewType) {
    return (
      <NewExerciseSheet
        isType start={{ name: text.trim() || wanted, muscle: null }} gymId={gymId} open={open} onClose={() => setNewType(false)}
        onAdded={(added) => {
          setType(added);
          setText('');
          read();
        }}
        onFailedLate={onFailedLate}
      />
    );
  }
  const found = closestTypes(types ?? [], wanted, text).filter(({ id }) => id !== type?.id).slice(0, SHOWN);
  return (
    <Sheet title="Add a machine" open={open} onClose={close}>
      <Field label="Name on the machine" value={name} onChange={setName} focus={open && !startName} />
      <Text size={15} colour="quiet" style={styles.label}>Type of machine</Text>
      <View style={styles.search}><Search value={text} onChange={setText} placeholder="Search types" /></View>
      {type && (
        <Press accessibilityState={{ selected: true }} onPress={() => setType(null)}>
          <Row title={type.name} right={<Icon name="tick" />} />
        </Press>
      )}
      {found.map((one) => (
        <Press
          key={one.id} accessibilityState={{ selected: false }}
          onPress={() => {
            setType(one);
            setText('');
          }}
        >
          <Row title={one.name} />
        </Press>
      ))}
      <Row title="It is another type" onPress={() => setNewType(true)} />
      {failed && <Text style={styles.failed}>That was not saved. Try again.</Text>}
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
