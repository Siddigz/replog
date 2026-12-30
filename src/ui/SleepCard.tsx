import { StyleSheet, View } from 'react-native';
import { notificationsOn, openSleepSettings } from '../device/notifications';
import { offerSleepSettings, setTold } from '../view/reminders';
import { useApp } from './app';
import { Button, IconButton } from './Button';
import { Card } from './Card';
import { useLive } from './live';
import { Text } from './Text';

/** Once, after the first workout: how to keep Samsung from silencing the reminders. Settings has it too. */
export function SleepCard() {
  const app = useApp();
  const { value: isOffered } = useLive(async () => notificationsOn() && offerSleepSettings(app.db, app.store));
  if (!isOffered) return null;
  // When this cannot be saved, the card stays.
  const putAway = () => { setTold(app.db, 'sleep').catch(() => {}); };
  return (
    <Card>
      <View style={styles.top}>
        <Text kind="strong" size={19} style={styles.title}>Let reminders through</Text>
        <IconButton icon="close" label="Put away" colour="button" onPress={putAway} />
      </View>
      <Text colour="quiet" style={styles.text}>Your phone can put apps to sleep. Add RepLog to the apps that never sleep.</Text>
      <Button
        kind="other" text="Open settings"
        onPress={() => {
          putAway();
          openSleepSettings();
        }}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1 },
  text: { marginTop: 4, marginBottom: 14 },
});
