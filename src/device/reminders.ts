import Rest from '../../modules/rest';
import type { ReminderPlan, ReminderText } from '../view/reminders';

/** Hands the phone the reminders to show from now on. */
export async function planReminders(plan: ReminderPlan): Promise<void> {
  await Rest?.setReminders(JSON.stringify(plan));
}

/** The day "Not this week" was good until. */
export const quietUntil = (): string | null => Rest?.quietUntil() ?? null;

export async function remindAt(at: number, { title, text }: ReminderText): Promise<void> {
  if (!Rest) throw new Error('This phone has no reminders');
  await Rest.remindAt(at, title, text);
}
