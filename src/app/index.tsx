import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text as NativeText, View } from 'react-native';
import { HOME } from '../core/home';
import { AtGym } from '../ui/AtGym';
import { BackupLine } from '../ui/BackupRow';
import { Bar } from '../ui/Bar';
import { BodyWeightSheet } from '../ui/BodyWeightSheet';
import { Button, IconButton } from '../ui/Button';
import { Chips } from '../ui/Chips';
import { HeatMap } from '../ui/HeatMap';
import { NewGymSheet } from '../ui/NewGymSheet';
import { NotificationsSheet } from '../ui/NotificationsSheet';
import { usePhone } from '../ui/phone';
import { readProblem } from '../ui/Problem';
import { Screen } from '../ui/Screen';
import { SleepCard } from '../ui/SleepCard';
import { Failure, Start } from '../ui/Start';
import { underMessage } from '../ui/still';
import { Heading, Text } from '../ui/Text';
import { Toast } from '../ui/Toast';
import type { Message } from '../ui/Toast';
import { UpdateLine } from '../ui/UpdateSheet';
import { useApp } from '../ui/app';
import { useOpenDay } from '../ui/day';
import { useGo } from '../ui/go';
import { useLive } from '../ui/live';
import { colours, fonts } from '../ui/theme';
import { chooseGym, undoMove } from '../view/gyms';
import { readHome, sinceText, startWorkout } from '../view/home';
import { Refused } from '../view/refused';
import { reopenWorkout } from '../view/workout';

export default function Home() {
  const app = useApp();
  const go = useGo();
  const phone = usePhone();
  const openDay = useOpenDay();
  const live = useLive(() => readHome(app.store, app.now(), app.timeZone));
  const [sheet, setSheet] = useState<'gym' | 'weight' | 'notifications' | null>(null);
  const [message, setMessage] = useState<Message | null>(null);

  const goOn = (id: string) => {
    go(async () => {
      await reopenWorkout(app.store, id, app.now());
      return { pathname: '/workout', params: { id } };
    }).catch((error: unknown) => setMessage({ text: error instanceof Refused ? `${error.message}.` : 'That did not work. Try again.' }));
  };

  useFocusEffect(useCallback(() => {
    const { workoutId, message: text, endedId } = app.forHome;
    app.forHome = {};
    if (text) setMessage({ text });
    if (endedId) setMessage({ text: 'Workout ended', onUndo: () => goOn(endedId) });
    if (workoutId) void go({ pathname: '/workout', params: { id: workoutId } });
    // `go` and `goOn` are other functions each time, and do the same.
  }, [app]));

  const { value: home, error } = live;
  if (!home) return error ? <Failure error={error} onRetry={live.reload} /> : <Start />;

  const { gyms, gymId, daysSince, week, weeks, open, openSince } = home;
  const close = () => setSheet(null);
  const failed = () => setMessage({ text: 'That did not work. Try again.' });
  const start = () => {
    if (!open) app.locate();
    go(async () => {
      const id = await startWorkout(app.store, app.now(), app.timeZone);
      return { pathname: '/workout', params: { id } };
    }).then(() => { phone.askOnce().catch(() => {}); }, failed);
  };
  const choosePlace = (id: string) => {
    chooseGym(app.store, id, app.now()).then((moved) => {
      if (!moved) return;
      setMessage({
        text: `Workout moved to ${gyms.find((gym) => gym.id === id)?.name ?? HOME.name}`,
        onUndo: () => { undoMove(app.store, moved, app.now()).catch(failed); },
      });
    }).catch(failed);
  };
  const failedLate = (what: string) => setMessage({ text: `${what} was not saved. Try again.` });
  const remind = () => {
    phone.remindInOneHour().then((time) => {
      if (time === null) setSheet('notifications');
      else setMessage({ text: `Reminder set for ${time}`, icon: 'bell' });
    }).catch(failed);
  };

  return (
    <>
      <Screen problem={readProblem(live)} footer={(
        <View style={styles.buttons}>
          <Button kind="go" text={open ? 'Continue workout' : 'Start workout'} onPress={start} />
          <View style={styles.pair}>
            <Button kind="tool" icon="bell" text={'Remind in 1\u00A0h'} style={styles.half} onPress={remind} />
            <Button kind="tool" icon="scale" text="My body weight" style={styles.half} onPress={() => setSheet('weight')} />
          </View>
        </View>
      )}>
        <View style={styles.parts}>
          {/* They are under the message, and a late tap on its Undo must not choose one. */}
          <View {...underMessage.catcher}>
            <Chips
              options={[...gyms.map(({ id, name }) => ({ key: id, text: name })), { key: HOME.id, text: HOME.name, icon: 'house' }]}
              chosen={gymId} onChoose={choosePlace}
              start={gyms.length === 0 && <Button kind="pill" icon="plus" text="Add your gym" style={styles.first} onPress={() => setSheet('gym')} />}
              end={gyms.length > 0 && <IconButton icon="plus" label="Add a gym" onPress={() => setSheet('gym')} />}
            />
          </View>

          <View style={styles.since}>
            <View accessible accessibilityRole="header" style={styles.sinceText}>
              {daysSince !== null && (
                <NativeText allowFontScaling={false} style={[styles.days, daysSince > 99 && styles.manyDays]}>{daysSince}</NativeText>
              )}
              <Text kind="title" size={34} style={daysSince !== null && styles.words}>{sinceText(daysSince)}</Text>
            </View>
            <IconButton icon="settings" label="Settings" onPress={() => { void go('/settings'); }} />
          </View>

          {openSince !== null && <AtGym since={openSince} gymId={open?.gym_id ?? null} />}
          <Bar week={{ done: week.days, goal: week.goal }} />
          <UpdateLine />
          <BackupLine />
          {/* Not below the 12 weeks, where only a strip of it shows. */}
          <SleepCard />

          <View>
            <View style={styles.title}>
              <Heading>Last 12 weeks</Heading>
              <Button kind="small" text="All stats" onPress={() => { void go('/stats'); }} />
            </View>
            <HeatMap weeks={weeks} onDay={(date) => { openDay(date).catch(failed); }} />
          </View>
        </View>
      </Screen>
      <NewGymSheet open={sheet === 'gym'} onClose={close} onFailedLate={failedLate} onPlace={(text) => setMessage({ text })} />
      <NotificationsSheet open={sheet === 'notifications'} onClose={close} />
      <BodyWeightSheet
        open={sheet === 'weight'} onClose={close} onFailedLate={failedLate}
        onSaved={(weight) => setMessage({ text: `Saved ${weight}`, icon: 'scale' })}
      />
      {/* It would not be seen under a sheet, so it waits. */}
      <Toast message={sheet ? null : message} onDone={() => setMessage(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  parts: { gap: 26 },
  first: { paddingLeft: 14 },
  since: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  sinceText: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 14 },
  // The line is as tall as the digits, so that they stand level with the words.
  days: { fontFamily: fonts.title, fontSize: 112, lineHeight: 134, marginVertical: -22, color: colours.text, includeFontPadding: false },
  manyDays: { fontSize: 76 },
  // Narrow enough to always take two lines. They are closer than in other titles, since the last one has no tails.
  words: { flexShrink: 1, maxWidth: 230, lineHeight: 36, marginVertical: 0 },
  title: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 10 },
  buttons: { gap: 10 },
  pair: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
});
