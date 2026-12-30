import { useRouter } from 'expo-router';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApp } from '../ui/app';
import { Button, Press } from '../ui/Button';
import { BarChart, ChartCard, Lengths, LineChart, Tile } from '../ui/charts';
import { useOpenDay } from '../ui/day';
import { ExerciseChoiceSheet } from '../ui/ExerciseChoiceSheet';
import { useGo } from '../ui/go';
import { Header } from '../ui/Header';
import { HeatMap } from '../ui/HeatMap';
import { Icon } from '../ui/Icon';
import { useLive } from '../ui/live';
import { readProblem } from '../ui/Problem';
import { Screen } from '../ui/Screen';
import { Failure, Start } from '../ui/Start';
import { Heading, Text } from '../ui/Text';
import { Toast } from '../ui/Toast';
import type { Message } from '../ui/Toast';
import type { Of } from '../view/machines';
import { readStats } from '../view/stats';

/** The chart, or what it needs before it says anything. */
const orNeeds = (isReady: boolean, needs: string, chart: ReactNode): ReactNode => (isReady ? chart : <Text colour="quiet">{needs}</Text>);

const earlierOf = ({ exerciseId, machineId }: Of) => ({ exerciseId, ...(machineId !== null && { machineId }) });

export default function StatsScreen() {
  const app = useApp();
  const router = useRouter();
  const go = useGo();
  const openDay = useOpenDay();
  const [exercise, setExercise] = useState<Of | null>(null);
  const live = useLive(() => readStats(app.store, { exercise }, app.now(), app.timeZone), JSON.stringify(exercise));
  const [isChoosing, setIsChoosing] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const { value: stats, error } = live;
  if (!stats) return error ? <Failure error={error} onRetry={live.reload} /> : <Start />;

  const { progress, exercises, weeks, goal, days, times, bodyWeight, gyms, usualMinutes, hasWorkouts } = stats;
  const failed = () => setMessage({ text: 'That did not work. Try again.' });
  const close = () => setIsChoosing(false);

  return (
    <>
      <Screen problem={readProblem(live)}>
        <Header title="Stats" onBack={() => router.back()} />
        <View style={styles.tiles}>
          <Tile value={String(stats.workoutsThisYear)} label={stats.workoutsThisYear === 1 ? 'workout this year' : 'workouts this year'} />
          <Tile value={usualMinutes === null ? 'Not yet' : `${usualMinutes} min`} label="usual workout" />
        </View>

        <View style={styles.earlier}>
          <View style={styles.title}>
            <Heading>Last 12 weeks</Heading>
            <Button kind="small" text="All workouts" onPress={() => { void go('/workouts'); }} />
          </View>
          <HeatMap weeks={stats.map} onDay={(date) => { openDay(date).catch(failed); }} />
        </View>

        <View style={styles.cards}>
          <ChartCard
            // Another one starts without a point chosen.
            key={`${progress?.exerciseId} ${progress?.machineId}`}
            title={progress?.title ?? 'Progress'} side={exercises.length > 1 ? 'Change' : undefined} onSide={() => setIsChoosing(true)}
          >
            {orNeeds(progress !== null && progress.points.length > 1, progress ? 'Log this in 2 workouts to see your progress.' : 'Log 2 workouts to see this.', progress && (
              <LineChart {...progress} least={0.15} />
            ))}
            {progress && (
              <Press onPress={() => { void go({ pathname: '/workouts', params: earlierOf(progress) }); }} style={styles.sessions}>
                <Text colour="quiet">Earlier workouts</Text>
                <Icon name="forward" size={16} colour="quiet" />
              </Press>
            )}
          </ChartCard>
          <ChartCard title="Workouts each week" side={`Goal is ${goal}`}>
            {orNeeds(hasWorkouts, 'Log a workout to see this.', <BarChart goal={goal} label="Days with a workout in each of the last 12 weeks" bars={weeks} />)}
          </ChartCard>
          <ChartCard title="Your usual days">
            {orNeeds(days.some(({ value }) => value > 0), 'Log a workout to see this.', <BarChart label="Workouts on each day of the week" bars={days} />)}
          </ChartCard>
          <ChartCard title="Your usual times">
            {orNeeds(times.length > 0, 'Log 5 workouts in RepLog to see this.', <BarChart label="Workouts at each time of the day" bars={times} />)}
          </ChartCard>
          <ChartCard title="My body weight">
            {orNeeds(bodyWeight.points.length > 1, 'Save your body weight on 2 days to see this.', <LineChart {...bodyWeight} least={0.05} />)}
          </ChartCard>
          <ChartCard title="Time at each gym" side="Average visit">
            {orNeeds(gyms.length > 0, 'End a workout at a gym to see this.', <Lengths rows={gyms} />)}
          </ChartCard>
        </View>
      </Screen>

      <ExerciseChoiceSheet
        exercises={exercises} chosen={progress} open={isChoosing} onClose={close}
        onChoose={(chosen) => {
          setExercise(chosen);
          close();
        }}
      />
      {/* It would not be seen under a sheet, so it waits. */}
      <Toast message={isChoosing ? null : message} onDone={() => setMessage(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: 8, marginTop: 14 },
  earlier: { marginTop: 22, marginBottom: 24 },
  title: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 10 },
  cards: { gap: 10 },
  // Large enough to press, without making the card much taller.
  sessions: { minHeight: 48, marginBottom: -13, flexDirection: 'row', alignItems: 'center', gap: 4 },
});
