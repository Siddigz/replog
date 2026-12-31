import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { isHome } from '../core/home';
import { useApp } from '../ui/app';
import { Row, RowCard } from '../ui/Card';
import { DataCard } from '../ui/DataCard';
import { useDone } from '../ui/done';
import { useGo } from '../ui/go';
import { Header } from '../ui/Header';
import { useLive } from '../ui/live';
import { NewGymSheet } from '../ui/NewGymSheet';
import { PermissionsCard } from '../ui/PermissionsCard';
import { readProblem } from '../ui/Problem';
import { ReportRow } from '../ui/ReportRow';
import { ReminderSettings } from '../ui/ReminderSettings';
import { Screen } from '../ui/Screen';
import { Failure, Start } from '../ui/Start';
import { Heading } from '../ui/Text';
import { Toast } from '../ui/Toast';
import type { Message } from '../ui/Toast';
import { UpdateRow } from '../ui/UpdateSheet';
import { WorkoutSettings } from '../ui/WorkoutSettings';
import { listGyms } from '../view/gyms';

export default function Settings() {
  const app = useApp();
  const go = useGo();
  const router = useRouter();
  const live = useLive(() => listGyms(app.store));
  const [isAdding, setAdding] = useState(false);
  const [isAsking, setAsking] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  useDone(setMessage);

  const { value: gyms, error } = live;
  const notSaved = () => setMessage({ text: 'That was not saved. Try again.' });
  if (!gyms) return error ? <Failure error={error} onRetry={live.reload} /> : <Start />;
  return (
    <>
      <Screen problem={readProblem(live)}>
        <Header title="Settings" onBack={() => router.back()} />
        <View style={styles.heading}><Heading>{gyms.some(({ id }) => isHome(id)) ? 'Gyms and home' : 'Gyms'}</Heading></View>
        <RowCard>
          {gyms.map(({ id, name }) => (
            <Row key={id} title={name} onPress={() => { void go({ pathname: '/gym/[id]', params: { id } }); }} />
          ))}
          <Row title="Add a gym" onPress={() => setAdding(true)} />
        </RowCard>
        <View style={styles.next}><Heading>Workouts</Heading></View>
        <WorkoutSettings onFailed={notSaved} />
        <ReminderSettings onFailed={notSaved} />
        <View style={styles.next}><Heading>My data</Heading></View>
        <DataCard onMessage={setMessage} onSheet={setAsking} />
        <View style={styles.next}><Heading>Permissions</Heading></View>
        <PermissionsCard />
        <View style={styles.next}>
          <RowCard>
            <UpdateRow />
            <Row title="Credits" onPress={() => { void go('/credits'); }} />
            <ReportRow onFailed={() => setMessage({ text: 'That did not work. Try again.' })} />
          </RowCard>
        </View>
      </Screen>
      <NewGymSheet
        open={isAdding} onClose={() => setAdding(false)}
        onFailedLate={(name) => setMessage({ text: `${name} was not saved. Try again.` })}
        onPlace={(text) => setMessage({ text })}
      />
      <Toast message={isAdding || isAsking ? null : message} onDone={() => setMessage(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  heading: { marginTop: 20, marginBottom: 10 },
  next: { marginTop: 26, marginBottom: 10 },
});
