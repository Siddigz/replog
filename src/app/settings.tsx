import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { isHome } from '../core/home';
import { useApp } from '../ui/app';
import { Row, RowCard } from '../ui/Card';
import { useDone } from '../ui/done';
import { useGo } from '../ui/go';
import { Header } from '../ui/Header';
import { useLive } from '../ui/live';
import { NewGymSheet } from '../ui/NewGymSheet';
import { readProblem } from '../ui/Problem';
import { ReminderSettings } from '../ui/ReminderSettings';
import { Screen } from '../ui/Screen';
import { Failure, Start } from '../ui/Start';
import { Heading, Text } from '../ui/Text';
import { Toast } from '../ui/Toast';
import type { Message } from '../ui/Toast';
import { UpdateCard } from '../ui/UpdateSheet';
import { listGyms } from '../view/gyms';

/** Only the gyms, the reminders and the updates so far. */
export default function Settings() {
  const app = useApp();
  const go = useGo();
  const router = useRouter();
  const live = useLive(() => listGyms(app.store));
  const [isAdding, setAdding] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  useDone(setMessage);

  const { value: gyms, error } = live;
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
        <ReminderSettings onFailed={() => setMessage({ text: 'That was not saved. Try again.' })} />
        <UpdateCard />
        <Text colour="quiet" style={styles.later}>The other settings are not ready yet.</Text>
      </Screen>
      <NewGymSheet
        open={isAdding} onClose={() => setAdding(false)}
        onFailedLate={(name) => setMessage({ text: `${name} was not saved. Try again.` })}
        onPlace={(text) => setMessage({ text })}
      />
      <Toast message={isAdding ? null : message} onDone={() => setMessage(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  heading: { marginTop: 20, marginBottom: 10 },
  later: { marginTop: 16 },
});
