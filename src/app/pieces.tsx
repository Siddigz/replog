// Every piece on one screen, to compare with the pictures. Only in development: metro.config.cjs leaves it out of a release.
import { useState } from 'react';
import { View } from 'react-native';
import { addDays } from '../core/dates';
import type { Muscle, Unit } from '../core/types';
import { Bar } from '../ui/Bar';
import { Body } from '../ui/Body';
import { Button, IconButton } from '../ui/Button';
import { Card, Row, RowCard } from '../ui/Card';
import { Chips } from '../ui/Chips';
import { ExerciseRow } from '../ui/ExerciseRow';
import { Field } from '../ui/Field';
import { Header } from '../ui/Header';
import { HeatMap } from '../ui/HeatMap';
import { Icon } from '../ui/Icon';
import { MusclePicker } from '../ui/MusclePicker';
import { Picture, Thumb } from '../ui/Picture';
import { Plate } from '../ui/Plate';
import { Screen } from '../ui/Screen';
import { Search } from '../ui/Search';
import { Sheet } from '../ui/Sheet';
import { StepRow, Stepper } from '../ui/Stepper';
import { Switch } from '../ui/Switch';
import { Heading, Text } from '../ui/Text';
import { Tick } from '../ui/Tick';
import { Toast } from '../ui/Toast';
import type { Message } from '../ui/Toast';
import { BarChart, ChartCard, Lengths, LineChart, Tile } from '../ui/charts';
import { Units } from '../ui/Units';
import { colours } from '../ui/theme';
import { monthLabels } from '../view/charts';

const LONG = 'Plate-Loaded Iso-Lateral Incline Chest Press Machine Mark IV';   // 60 characters
const BENCH = 'Barbell_Bench_Press_-_Medium_Grip';

const TRAINED = [2, 5, 8, 11, 16, 19, 22, 24, 31, 33, 37, 45, 47, 52, 55, 59, 61, 66, 68, 72, 78];
const weeks = Array.from({ length: 12 }, (_, week) => Array.from({ length: 7 }, (_, day) => {
  const n = week * 7 + day;
  return { date: addDays('2026-10-04', n), trained: TRAINED.includes(n), future: n > 81, today: n === 81 };
}));

const COUNTS = [2, 3, 1, 3, 2, 0, 1, 2, 3, 3, 2, 1];
const mondays = COUNTS.map((_, i) => addDays('2026-10-05', i * 7));
const months = monthLabels(mondays);

/** One value every `days` days. */
const line = (values: number[], days = 7) => values.map((value, i) => {
  const date = addDays('2026-10-05', i * days);
  return { date, value, detail: `${date}, ${value} lb` };
});
const BREAK = line([165, 170, 175, 165, 170]).map((point, i) => (i < 3 ? point : { ...point, date: addDays(point.date, 60) }));

const none = () => {};

export default function Pieces() {
  const [long, setLong] = useState(false);
  const [gym, setGym] = useState('a');
  const [focus, setFocus] = useState('Push');
  const [weight, setWeight] = useState<number | null>(185);
  const [reps, setReps] = useState<number | null>(7);
  const [empty, setEmpty] = useState<number | null>(null);
  const [muscles, setMuscles] = useState<Muscle[]>(['chest', 'triceps']);
  const [bodyUnit, setBodyUnit] = useState<Unit>('lb');
  const [text, setText] = useState('');
  const [note, setNote] = useState('Seat 4, handles at 2');
  const [name, setName] = useState('Chest press 2');
  const [on, setOn] = useState(true);
  const [rest, setRest] = useState(90);
  const [sheet, setSheet] = useState<'settings' | 'pictures' | 'question' | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const called = (short: string) => (long ? LONG : short);
  const close = () => setSheet(null);

  return (
    <>
      <Screen footer={<Button kind="log" text="Log set 3" onPress={() => setMessage({ text: `Logged ${weight} lb, ${reps} reps`, icon: 'trophy' })} />}>
        <View style={{ gap: 18 }}>
          <Header title={called('Bench press')} onBack={none}>
            <IconButton icon="trophy" label="Best weights" onPress={() => setSheet('question')} />
            <IconButton icon="settings" label="Settings" onPress={() => setSheet('settings')} />
          </Header>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Body height={100} colours={{ chest: colours.muscle, shoulders: colours.gold, triceps: colours.gold }} />
            <View style={{ flex: 1 }}><Text kind="strong">Chest</Text><Text colour="quiet">Rack height 5, feet flat</Text></View>
            <Thumb exerciseId={BENCH} width={78} height={92} colour="card" onPress={() => setSheet('pictures')} />
          </View>
          <Bar plates={[45, 25]} unit="lb" />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Stepper label="Weight" unit="lb" value={weight} step={5} min={0} onChange={setWeight} />
            <Stepper label="Reps" value={reps} step={1} min={1} onChange={setReps} />
          </View>
          <View style={{ alignItems: 'center' }}><Text kind="title" size={32}>72 s</Text></View>
          <Row title="Weight becomes 200 in 8 s" onPress={() => setTimeout(() => setWeight(200), 8000)} />
          <Row title="Long names" right={<Switch label="Long names" on={long} onChange={setLong} />} />

          <Chips
            options={[{ key: 'a', text: called('Gym A') }, { key: 'b', text: 'Gym B' }, { key: 'home', text: 'Home', icon: 'house' }]}
            chosen={gym} onChoose={setGym} end={<IconButton icon="plus" label="Add a gym" onPress={none} />}
          />
          <Bar week={{ done: ['Mon'], goal: 3 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Heading>Last 12 weeks</Heading>
            <Button kind="small" text="All stats" onPress={none} />
          </View>
          <HeatMap weeks={weeks} />
          <Button kind="go" text="Start workout" onPress={none} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button kind="tool" icon="bell" text="Remind in 1 h" onPress={none} style={{ flex: 1 }} />
            <Button kind="tool" icon="scale" text="My body weight" onPress={none} style={{ flex: 1 }} />
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text colour="quiet" lines={1}>{`Push day at ${called('Gym A')}`}</Text>
              <Text kind="title" size={50}>42 min</Text>
            </View>
            <Button kind="outline" text="End workout" onPress={none} />
          </View>
          <Heading>Days rested</Heading>
          <View style={{ flexDirection: 'row', marginHorizontal: -4 }}>
            <Plate group="Legs" days={9} onPress={none} />
            <Plate group="Shoulders" days={5} onPress={none} />
            <Plate group="Arms" days={4} onPress={none} />
            <Plate group="Back" days={2} onPress={none} />
            <Plate group="Chest" days={0} onPress={none} />
          </View>
          <Heading>Do next</Heading>
          <Chips
            fill options={['Any', 'Push', 'Pull', 'Legs', 'More'].map((key) => ({ key, text: key }))}
            chosen={focus} onChoose={setFocus}
          />
          <View style={{ gap: 8 }}>
            <ExerciseRow
              exerciseId="Side_Lateral_Raise" title={called('Lateral raise')} large lines={['Shoulders, 5 days ago']} onPress={none}
              onLongPress={() => setMessage({ text: 'Hidden at Gym A', onUndo: none })}
            />
            <ExerciseRow exerciseId="Triceps_Pushdown" title="Triceps pushdown" large lines={['Triceps, 4 days ago']} onPress={none} />
            <ExerciseRow
              exerciseId="Butterfly" title="Pec fly" large lines={['Chest, not done yet']} hint="New, if your gym has it" onPress={none}
            />
            <Button kind="tool" icon="search" text="Find another exercise" onPress={none} />
          </View>
          <Card>
            <Text kind="strong" size={19}>{called('Bench press')}</Text>
            <Text colour="quiet">Chest, also triceps</Text>
            <Icon name="trophy" size={18} colour="gold" />
          </Card>

          <Search value={text} onChange={setText} placeholder="Exercise or machine name" />
          <MusclePicker chosen={muscles} onChange={setMuscles} onMoved={none} />
          <View style={{ gap: 8 }}>
            <ExerciseRow
              exerciseId="Leverage_Chest_Press" title={called('Chest press 2')} lines={['Machine chest press']}
              right={<Tick label={called('Chest press 2')} on={on} onChange={setOn} />} onPress={() => setOn(!on)}
            />
            <ExerciseRow exerciseId="Seated_Leg_Curl" title="Seated leg curl" lines={['Mostly hamstrings']} right={<Text colour="quiet">Today</Text>} onPress={none} />
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Search value={text} onChange={setText} placeholder="Search" />
            <Button kind="add" icon="plus" text="Add a machine" onPress={none} />
          </View>

          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}><Tile value="112" label="workouts this year" /><Tile value="58 min" label="usual workout" /></View>
            <ChartCard title={called('Bench press')} side="Change" onSide={() => setMessage({ text: 'Change' })}>
              <LineChart points={line([165, 165, 170, 170, 175, 180, 180, 185])} least={0.15} first="165" now="185 lb" from="Oct 5" to="Today" />
            </ChartCard>
            <ChartCard title="Workouts each week" side="Goal is 3">
              <BarChart
                goal={3} label="Workouts in each of the last 12 weeks"
                bars={COUNTS.map((value, i) => ({ value, name: months[i], marked: i === 9 || i === 11, detail: `Week ${i + 1}, ${value}` }))}
              />
            </ChartCard>
            <ChartCard title="Your usual days" side="Mostly around 6 pm">
              <BarChart
                label="Workouts on each day of the week"
                bars={[9, 6, 8, 7, 5, 3, 2].map((value, i) => {
                  const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i];
                  return { value, name: day, marked: i === 0, detail: `${day}, ${value} workouts` };
                })}
              />
            </ChartCard>
            <ChartCard title="My body weight">
              <LineChart
                points={line([171.6, 171.4, 171.5, 172, 172.3, 172.5, 172.9, 173.1, 173.4, 173.4871])} least={0.05} first="171.2" now="173.9 lb" from="Oct" to="Dec"
                dots={line([171.2, 172, 171, 172.6, 171.9, 172.9, 172.4, 173.8, 173, 173.9, 172.8, 173.3, 173.9], 5)}
              />
            </ChartCard>
            <ChartCard title="Time at each gym" side="Average visit">
              <Lengths rows={[
                { name: called('Gym A'), value: 62, text: '62 min' }, { name: 'Gym B', value: 55, text: '55 min' }, { name: 'Gym C', value: 41, text: '41 min' },
              ]} />
            </ChartCard>
          </View>

          <Heading size={23}>Workouts</Heading>
          <RowCard>
            <Row title="Weight unit" value="lb" onPress={none} />
            <Row title="Body weight" right={<Units unit={bodyUnit} onChoose={setBodyUnit} />} />
            <Row title={called('Gym A')} value="28 machines" onPress={none} />
            <Row title="Backup" detail="Last backed up today, 6:42 pm" onPress={none} />
            <Row title="Remind me to go" right={<Switch label="Remind me to go" on={on} onChange={setOn} />} />
          </RowCard>

          <Heading size={23}>Harder cases</Heading>
          <Bar plates={[45, 45, 45, 45, 35, 25, 10, 5, 2.5]} unit="lb" />
          <Bar plates={[25, 20, 15, 10, 5, 2.5, 1.25]} unit="kg" />
          <Bar plates={[45, 45, 25, 5, 2.5]} unit="lb" />
          <Bar plates={[]} unit="lb" />
          <Bar height={60} plates={[45, 25]} unit="lb" />
          <Bar height={60} plates={[10, 10, 2.5]} unit="lb" />
          <Bar height={60} plates={[45, 45, 45, 45, 45, 45, 25, 5, 2.5]} unit="lb" makes={650} />
          <Bar height={60} plates={[25, 25, 5, 2.5, 1.25]} unit="kg" makes={87.5} />
          <Bar height={60} plates={[45, 45, 45, 45, 35, 25, 10, 5, 2.5]} unit="lb" />
          <Bar height={60} plates={[25, 20, 15, 10, 5, 2.5, 1.25]} unit="kg" makes={177.5} />
          <Bar height={60} plates={[]} unit="lb" makes={45} />
          <Bar week={{ done: ['Mon', 'Tue', 'Wed', 'Fri'], goal: 3 }} />
          <Bar week={{ done: ['Mon', 'Tue'], goal: 7 }} />
          <View style={{ flexDirection: 'row' }}>
            {(['Legs', 'Shoulders', 'Arms', 'Back', 'Chest'] as const).map((group, i) => (
              <Plate key={group} group={group} days={[null, 120, 12, 1, 0][i]} onPress={none} />
            ))}
          </View>
          <LineChart points={line([185, 150, 140])} first="185" now="140 lb" from="Oct 5" to="Today" />
          <LineChart points={BREAK} first="165" now="170 lb" from="Oct 5" to="Today" />
          <LineChart points={line([185])} first="185" now="185 lb" from="Today" to="Today" />
          <Button kind="main" text="Not now" disabled onPress={none} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Stepper label="Weight" unit="kg" value={empty} step={2.5} min={0} onChange={setEmpty} />
            <Stepper label="Weight" unit="kg" value={1234.75} step={2.5} min={0} onChange={setWeight} />
          </View>
        </View>
      </Screen>

      <Sheet name="pieces" title={called('Chest press 2')} subtitle="Machine chest press at Gym A" open={sheet === 'settings'} onClose={close}>
        <Field label="Name on the machine" value={name} onChange={setName} />
        <Field label="Note" value={note} onChange={setNote} multiline />
        <StepRow title="Rest" value={`${rest} s`} onLess={() => setRest(rest - 15)} onMore={() => setRest(rest + 15)} />
        <StepRow title="Reps to aim for" value="8 to 12" onLess={none} onMore={none} />
        <Row title="Show plates to load" right={<Switch label="Show plates to load" on={on} onChange={setOn} />} />
        <Row title="Not at this gym" onPress={none} />
      </Sheet>
      <Sheet name="pieces" title={called('Bench press')} subtitle="Chest, also triceps and shoulders" open={sheet === 'pictures'} onClose={close}>
        <Picture exerciseId={BENCH} />
      </Sheet>
      <Sheet name="pieces" title="Same machine as at Gym B?" open={sheet === 'question'} onClose={close}>
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 10 }}>
            <Thumb exerciseId="Seated_Leg_Curl" width={110} height={100} />
            <View style={{ flex: 1 }}>
              <Text kind="strong" size={19} lines={2}>{called('Seated leg curl')}</Text>
              <Text colour="quiet">Last time at Gym B</Text>
              <Text colour="quiet">90 lb, 10 reps</Text>
            </View>
          </View>
          <Button kind="main" text="Different, or not sure" onPress={close} />
          <Button kind="other" text="Same machine" onPress={close} />
        </View>
      </Sheet>
      <Toast message={message} onDone={() => setMessage(null)} />
    </>
  );
}
