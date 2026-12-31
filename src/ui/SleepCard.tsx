import { StyleSheet, View } from 'react-native';
import { notificationsOn, openSleepSettings } from '../device/notifications';
import { offerSleepSettings, setTold } from '../view/reminders';
import { useApp } from './app';
import { IconButton, Press } from './Button';
import { useLive } from './live';
import { Text } from './Text';
import { colours } from './theme';

/** Once, after the first workout: how to keep Samsung from silencing the reminders. Settings has it when one did not come. */
export function SleepCard() {
  const app = useApp();
  const { value: isOffered } = useLive(async () => notificationsOn() && offerSleepSettings(app.db, app.store));
  if (!isOffered) return null;
  // When this cannot be saved, the card stays.
  const putAway = () => { setTold(app.db, 'sleep').catch(() => {}); };
  return (
    <View style={styles.row}>
      <Press
        style={styles.names}
        onPress={() => {
          putAway();
          openSleepSettings();
        }}
      >
        <Text kind="strong">Keep RepLog awake</Text>
        <Text size={15} colour="quiet">For reminders: add it to the apps that never sleep</Text>
      </Press>
      <IconButton icon="close" label="Put away" colour="button" onPress={putAway} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 8, paddingVertical: 6, borderRadius: 16, backgroundColor: colours.card },
  names: { flex: 1, minHeight: 48, justifyContent: 'center' },
});
