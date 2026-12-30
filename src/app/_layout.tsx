import type { ErrorBoundaryProps } from 'expo-router';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { StatusBar } from 'react-native';
import { AppContext, startApp } from '../ui/app';
import type { App } from '../ui/app';
import { useArrival } from '../ui/arrival';
import { PhoneProvider } from '../ui/phone';
import { AppProblem } from '../ui/Problem';
import { RestProvider } from '../ui/rest';
import { Failure, Start } from '../ui/Start';
import { colours } from '../ui/theme';
import { useWake } from '../ui/wake';

/** Shown when a screen fails. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return <Failure error={error} onRetry={() => { void retry(); }} />;
}

export default function Layout() {
  const [app, setApp] = useState<App | null>(null);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const [attempt, setAttempt] = useState(1);
  const problem = useWake(app);
  useArrival(app);

  useEffect(() => {
    startApp().then(setApp, (error: unknown) => setFailure({ error }));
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
                <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colours.background } }} />
              </PhoneProvider>
            </RestProvider>
          </AppProblem>
        </AppContext>
      ) : failure ? <Failure error={failure.error} onRetry={retry} /> : <Start />}
    </>
  );
}
