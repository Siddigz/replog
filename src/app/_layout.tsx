import type { ErrorBoundaryProps } from 'expo-router';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import { note } from '../device/trace';
import { AppContext, startApp } from '../ui/app';
import type { App } from '../ui/app';
import { ArrivalLink } from '../ui/ArrivalLink';
import { useBackups } from '../ui/backup';
import { PhoneProvider } from '../ui/phone';
import { AppProblem } from '../ui/Problem';
import { RestProvider } from '../ui/rest';
import { Failure, Start } from '../ui/Start';
import { useLostTaps } from '../ui/lostTaps';
import { screens } from '../ui/still';
import { colours } from '../ui/theme';
import { useTrace } from '../ui/trace';
import { useWake } from '../ui/wake';
import { WidgetLink } from '../ui/widget';

/** Shown when a screen fails. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => note({ what: 'error', where: 'screen', error }), [error]);
  return <Failure error={error} onRetry={() => { void retry(); }} />;
}

export default function Layout() {
  const [app, setApp] = useState<App | null>(null);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const [attempt, setAttempt] = useState(1);
  const problem = useWake(app);
  useBackups(app);
  useTrace();
  const taps = useLostTaps();

  useEffect(() => {
    startApp().then(setApp, (error: unknown) => {
      note({ what: 'error', where: 'app', error });
      setFailure({ error });
    });
  }, [attempt]);

  const retry = () => {
    setFailure(null);
    setAttempt(attempt + 1);
  };

  return (
    <>
      <StatusBar barStyle="light-content" />
      {app ? (
        <AppContext value={app}>
          <AppProblem value={problem}>
            <RestProvider>
              <PhoneProvider>
                <View style={styles.all} {...screens.catcher} {...taps}>
                  <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colours.background } }} />
                </View>
                <ArrivalLink />
                <WidgetLink />
              </PhoneProvider>
            </RestProvider>
          </AppProblem>
        </AppContext>
      ) : failure ? <Failure error={failure.error} onRetry={retry} /> : <Start />}
    </>
  );
}

const styles = StyleSheet.create({ all: { flex: 1, backgroundColor: colours.background } });
