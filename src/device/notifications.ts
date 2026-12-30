import { PermissionsAndroid } from 'react-native';
import phone from '../../modules/phone';
import Rest from '../../modules/rest';

export const notificationsOn = (): boolean => phone?.hasNotifications() ?? false;

/** Whether a reminder would be seen. The owner can switch off that kind alone. */
export const remindersOn = (): boolean => notificationsOn() && !phone!.silencedKinds().includes('reminders');

/** Shows Android's question, unless it was refused twice before. True when they are allowed. */
export async function askForNotifications(): Promise<boolean> {
  if (!phone) return false;
  if (!notificationsOn()) await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  return notificationsOn();
}

export const openNotificationSettings = (): void => phone?.open('notifications');

/** Samsung's list of apps that it never puts to sleep. */
export const openSleepSettings = (): void => phone?.open('sleep');

export const phoneProblems = () => Rest?.problems() ?? [];
