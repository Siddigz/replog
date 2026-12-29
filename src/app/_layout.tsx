import type { ErrorBoundaryProps } from 'expo-router';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { StatusBar } from 'react-native';
import { AppContext, startApp } from '../ui/app';
import type { App } from '../ui/app';
import { Failure, Start } from '../ui/Start';

/** Shown when a screen fails. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return <Failure error={error} onRetry={() => { void retry(); }} />;
}

export default function Layout() {
  const [app, setApp] = useState<App | null>(null);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const [attempt, setAttempt] = useState(1);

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
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#1B2027' } }} />
        </AppContext>
      ) : failure ? <Failure error={failure.error} onRetry={retry} /> : <Start />}
    </>
  );
}
