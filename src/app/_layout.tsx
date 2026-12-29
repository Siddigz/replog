import type { ErrorBoundaryProps } from 'expo-router';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, StatusBar } from 'react-native';
import { AppContext, startApp } from '../ui/app';
import type { App } from '../ui/app';
import { Failure, Start } from '../ui/Start';
import { colours } from '../ui/theme';
import { closeStaleWorkouts } from '../view/home';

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

  // Hours or days can have passed while the app was in the background.
  useEffect(() => {
    if (!app) return;
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      // Screens read again whatever happens, and show what is wrong with the database.
      closeStaleWorkouts(app.store, app.now()).catch(() => {}).finally(app.changes.notify);
    });
    return () => listener.remove();
  }, [app]);

  const retry = () => {
    setFailure(null);
    setAttempt(attempt + 1);
  };

  return (
    <>
      <StatusBar barStyle="light-content" />
      {app ? (
        <AppContext value={app}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colours.background } }} />
        </AppContext>
      ) : failure ? <Failure error={failure.error} onRetry={retry} /> : <Start />}
    </>
  );
}
