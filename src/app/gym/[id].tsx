import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { isHome } from '../../core/home';
import { AddMachineSheet } from '../../ui/AddMachineSheet';
import { useApp } from '../../ui/app';
import { Button, IconButton } from '../../ui/Button';
import { Chips } from '../../ui/Chips';
import { hiddenAt, useDone } from '../../ui/done';
import { ExerciseRow } from '../../ui/ExerciseRow';
import { ExerciseSettingsSheet } from '../../ui/ExerciseSettingsSheet';
import { GymSettingsSheet } from '../../ui/GymSettingsSheet';
import { Header } from '../../ui/Header';
import { useLive } from '../../ui/live';
import { NewExerciseSheet } from '../../ui/NewExerciseSheet';
import { useOnce } from '../../ui/once';
import { readProblem } from '../../ui/Problem';
import { SameMachineSheet } from '../../ui/SameMachineSheet';
import { Screen } from '../../ui/Screen';
import { Search } from '../../ui/Search';
import { Failure, Start } from '../../ui/Start';
import { Heading, Text } from '../../ui/Text';
import { Tick } from '../../ui/Tick';
import { Toast } from '../../ui/Toast';
import type { Message } from '../../ui/Toast';
import { searchKey } from '../../view/find';
import { PARTS, inOrder, readGym, rowKey, rowText, tick, untick } from '../../view/gymList';
import type { GymList, GymRow, Part, RowOrder } from '../../view/gymList';
import { wordsAt } from '../../view/gyms';
import { answerSame } from '../../view/machines';
import type { SameQuestion } from '../../view/machines';

type Item = { heading: string } | GymRow;
interface Shown { list: GymList; order: RowOrder; filter: string; text: string }
const ALL = 'All';

export default function GymScreen() {
  const { id: gymId } = useLocalSearchParams<{ id: string }>();
  const app = useApp();
  const router = useRouter();
  const [text, setText] = useState('');
  const [group, setGroup] = useState<Part | null>(null);
  // What was last on screen stays when the gym was deleted, until this screen is left.
  const filter = JSON.stringify([text, group]);
  const live: { value: Shown | null; error: Error | null; reload(): void } = useLive(async () => {
    const list = await readGym(app.store, gymId, { text, group });
    if (!list && !live.value) throw new Error('This gym was deleted');
    if (!list) return live.value!;
    // The order is set when the list opens or another part of it is shown.
    const held = live.value?.filter === filter ? live.value.order : list.yours.map(rowKey);
    const { rows, order } = inOrder(list.yours, held, gymId);
    return { list: { ...list, yours: rows }, order, filter, text };
  }, filter);
  const [sheet, setSheet] = useState<'add' | 'new' | 'gym' | 'row' | 'same' | null>(null);
  // These stay while their sheet closes.
  const [row, setRow] = useState<GymRow | null>(null);
  const [question, setQuestion] = useState<SameQuestion | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const tell = useDone(setMessage);
  const { failed, isBusy, clear, once } = useOnce();
  const { width, fontScale } = useWindowDimensions();
  // With large letters there is no room for a word to search beside the button.
  const isStacked = width / fontScale < 300;

  const { value, error } = live;
  if (!value) return error ? <Failure error={error} onRetry={live.reload} /> : <Start />;
  // The words go with the list on screen, which can be of a moment ago.
  const { list: { name, yours, others }, text: searched } = value;
  const isSearch = searchKey(searched) !== '';
  const words = wordsAt(gymId);

  const say = (what: string) => setMessage({ text: what });
  const close = () => { if (!isBusy()) setSheet(null); };
  const change = async (of: GymRow) => {
    try {
      if (of.on) {
        const rows = await untick(app.store, of, gymId);
        // Nothing after a second tap.
        if (rows.length > 0) tell(hiddenAt(app, of.title, name, rows));
        return;
      }
      const result = await tick(app.store, of, gymId);
      if (result === 'done') return;
      clear();
      setRow(of);
      setQuestion(result.ask);
      setSheet('same');
    } catch {
      say('That was not saved. Try again.');
    }
  };
  const press = (of: GymRow) => {
    // A type of machine has nothing to set before there is a machine.
    if (of.machineId === null && !of.own) return void change(of);
    setRow(of);
    setSheet('row');
  };
  const items: Item[] = [
    // At Home they are all in one list.
    ...(yours.length > 0 && words.title === null ? [{ heading: 'Your machines' }] : []), ...yours,
    ...(others.length > 0 ? [{ heading: isSearch ? 'Other exercises' : yours.length > 0 ? 'Other common machines' : 'Common machines' }, ...others] : []),
  ];

  return (
    <>
      <Screen
        problem={readProblem(live)}
        rows={{
          data: items,
          keyExtractor: (item) => ('heading' in item ? item.heading : `${item.exerciseId} ${item.machineId}`),
          renderItem: ({ item }) => ('heading' in item ? <View style={styles.heading}><Heading>{item.heading}</Heading></View> : (
            <View style={styles.row}>
              <ExerciseRow
                exerciseId={item.exerciseId} title={item.title} lines={[rowText(item)]} onPress={() => press(item)}
                control={<Tick label={`${item.title} at ${name}`} on={item.on} onChange={() => { void change(item); }} />}
              />
            </View>
          )),
        }}
      >
        <Header title={words.title ?? name} onBack={() => router.back()}>
          <IconButton icon="settings" label={words.settings} onPress={() => setSheet('gym')} />
        </Header>
        <Text colour="quiet">{words.hint}</Text>
        <View style={[styles.tools, isStacked && styles.stacked]}>
          <View style={[styles.search, !isStacked && styles.beside]}><Search value={text} onChange={setText} placeholder="Search" /></View>
          <Button kind="add" icon="plus" text="Add a machine" onPress={() => setSheet('add')} />
        </View>
        <View style={words.title !== null && styles.noHeading}>
          <Chips
            options={[ALL, ...PARTS].map((part) => ({ key: part, text: part }))} chosen={group ?? ALL}
            onChoose={(part) => setGroup(part === ALL ? null : part as Part)}
          />
        </View>
        {items.length === 0 && (
          <Text colour="quiet" style={styles.nothing}>
            {!isSearch ? 'No machines for this part of the body.'
              : group ? 'Nothing found for this part of the body.'
                : isHome(gymId) ? 'Nothing found.' : 'Nothing found. Add it as a machine if it’s here.'}
          </Text>
        )}
        {items.length === 0 && isSearch && isHome(gymId) && (
          <Button kind="main" icon="plus" text={`Add “${searched.trim()}”`} style={styles.addOwn} onPress={() => setSheet('new')} />
        )}
      </Screen>

      <AddMachineSheet
        gymId={gymId} startName={text.trim()} open={sheet === 'add'} onClose={close}
        onAdded={(added) => {
          setSheet(null);
          setText('');
          say(`${added} added`);
        }}
        onFailedLate={(added) => say(`${added} was not saved. Try again.`)}
      />
      <NewExerciseSheet
        start={{ name: text.trim(), muscles: [] }} gymId={gymId} open={sheet === 'new'} onClose={close}
        onAdded={(added) => {
          setText('');
          setGroup(null);
          say(`${added.name} added`);
        }}
        onFailedLate={(added) => say(`${added} was not saved. Try again.`)}
      />
      <GymSettingsSheet
        gymId={gymId} name={name} open={sheet === 'gym'} onClose={close} onFailedLate={say}
        onDeleted={(done) => {
          setSheet(null);
          // The screen under this one tells it.
          app.justDone = done;
          router.back();
        }}
      />
      {row && (
        <ExerciseSettingsSheet
          exerciseId={row.exerciseId} machineId={row.machineId} gymId={row.on ? gymId : null} title={row.title}
          open={sheet === 'row'} onlyOwn={row.machineId === null} onClose={close} onMachine={() => {}}
          onDone={(done) => {
            setSheet(null);
            tell(done);
          }}
          onFailedLate={() => say('The settings were not saved. Try again.')}
        />
      )}
      {row && question && (
        <SameMachineSheet
          exerciseId={row.exerciseId} question={question} open={sheet === 'same'} failed={failed} onClose={close}
          onAnswer={(same) => once(async () => {
            await answerSame(app.store, { machineId: question.machineId, gymId, same });
            setSheet(null);
          })}
        />
      )}
      {/* It would not be seen under a sheet, so it waits. */}
      <Toast message={sheet ? null : message} onDone={() => setMessage(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  tools: { flexDirection: 'row', gap: 8, marginTop: 12, marginBottom: 12 },
  stacked: { flexDirection: 'column' },
  search: { flexDirection: 'row' },
  beside: { flex: 1 },
  heading: { marginTop: 20, marginBottom: 10 },
  row: { marginBottom: 8 },
  noHeading: { marginBottom: 14 },
  nothing: { marginTop: 20 },
  addOwn: { marginTop: 14 },
});
