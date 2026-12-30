import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { notificationsOn, openNotificationSettings, openSleepSettings, phoneProblems, remindersOn } from '../device/notifications';
import { problemText, stepMinute, timeText } from '../view/reminders';
import { settings } from '../view/settings';
import type { Settings } from '../view/settings';
import { useApp } from './app';
import { Row, RowCard } from './Card';
import { useLive } from './live';
import { StepRow } from './Stepper';
import { Switch } from './Switch';
import { Heading, Text } from './Text';

type Own = Pick<Settings, 'remind' | 'daysOff' | 'fixedMinute'>;

const MOST_DAYS = 14;
const FIRST_TIME = 20 * 60;

/** The part of Settings about reminders, with its heading. `onFailed` is for a change that was not saved. */
export function ReminderSettings({ onFailed }: { onFailed(): void }) {
  const app = useApp();
  const { get, set } = settings(app.store);
  const { value } = useLive(async () => ({
    saved: { remind: await get('remind'), daysOff: await get('daysOff'), fixedMinute: await get('fixedMinute') },
    isAllowed: notificationsOn(),
    isShown: remindersOn(),
    problem: problemText(phoneProblems(), app.now(), app.timeZone),
  }));
  // What was changed here, which can be ahead of what is saved.
  const [changed, setChanged] = useState<Partial<Own>>({});
  if (!value) return null;

  const { remind, daysOff, fixedMinute } = { ...value.saved, ...changed };
  const change = <K extends keyof Own>(key: K, to: Settings[K]) => {
    setChanged((before) => ({ ...before, [key]: to }));
    set(key, to).catch(() => {
      setChanged(({ [key]: _, ...others }) => others as Partial<Own>);
      onFailed();
    });
  };
  const stepDays = (by: number) => change('daysOff', Math.min(Math.max(daysOff + by, 1), Math.max(daysOff, MOST_DAYS)));
  const time = fixedMinute ?? FIRST_TIME;
  return (
    <>
      <View style={styles.heading}><Heading>Reminders</Heading></View>
      <RowCard>
        {!value.isAllowed && (
          <Row title="Turn on notifications" detail="For reminders, and the countdown while locked" onPress={openNotificationSettings} />
        )}
        {value.isAllowed && !value.isShown && (
          <Row title="Turn on reminders" detail="They are off in the settings of your phone" onPress={openNotificationSettings} />
        )}
        <Row title="Remind me to go" right={<Switch label="Remind me to go" on={remind} onChange={(on) => change('remind', on)} />} />
        {remind && (
          <>
            <StepRow
              title="After" value={`${daysOff} ${daysOff === 1 ? 'day' : 'days'} off`}
              onLess={() => stepDays(-1)} onMore={() => stepDays(1)}
            />
            <Row
              title="Time from my workouts" detail="2 hours before you usually go"
              right={(
                <Switch
                  label="Time from my workouts" on={fixedMinute === null}
                  onChange={(on) => change('fixedMinute', on ? null : FIRST_TIME)}
                />
              )}
            />
            {fixedMinute !== null && (
              <StepRow
                title="Time" value={timeText(time)}
                onLess={() => change('fixedMinute', stepMinute(time, -1))} onMore={() => change('fixedMinute', stepMinute(time, 1))}
              />
            )}
          </>
        )}
        {value.problem && <Row title="Keep RepLog awake" detail="Add it to the apps that never sleep" onPress={openSleepSettings} />}
      </RowCard>
      {value.problem && <Text colour="quiet" style={styles.problem}>{value.problem}</Text>}
    </>
  );
}

const styles = StyleSheet.create({
  heading: { marginTop: 26, marginBottom: 10 },
  problem: { marginTop: 10 },
});
