import { StyleSheet } from 'react-native';
import { openNotificationSettings } from '../device/notifications';
import { Button } from './Button';
import { Sheet } from './Sheet';
import { Text } from './Text';

/** For something that needs notifications while they are off. */
export function NotificationsSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  return (
    <Sheet name="notifications" title="Notifications are off" open={open} onClose={onClose}>
      <Text style={styles.text}>RepLog needs them to remind you. You can turn them on in the settings of your phone.</Text>
      <Button
        kind="main" text="Open settings"
        onPress={() => {
          onClose();
          openNotificationSettings();
        }}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({ text: { marginBottom: 18 } });
