import { PermissionsAndroid } from 'react-native';
import Rest from '../../modules/rest';

export const notificationsOn = (): boolean => Rest?.notificationsOn() ?? false;

/** Shows Android's question, unless it was refused twice before. True when they are allowed. */
export async function askForNotifications(): Promise<boolean> {
  if (!Rest) return false;
  if (!notificationsOn()) await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  return notificationsOn();
}

export const openNotificationSettings = (): void => Rest?.openSettings('notifications');

/** Samsung's list of apps that it never puts to sleep. */
export const openSleepSettings = (): void => Rest?.openSettings('sleep');

export const phoneProblems = () => Rest?.problems() ?? [];
