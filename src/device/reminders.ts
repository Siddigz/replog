// Reminders need notifications, which the app does not have yet.

export async function remindInOneHour(): Promise<'set' | 'unavailable'> {
  return 'unavailable';
}
