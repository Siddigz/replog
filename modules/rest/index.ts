import { requireOptionalNativeModule } from 'expo';

/** Something Android held back: how late a beep was, or when a reminder that never came was due. */
export interface PhoneProblem { what: 'beep' | 'reminder'; at: number; lateMs: number }

/** The Kotlin side is in android/. It only shows and times what it is given. */
interface RestModule {
  /**
   * Counts down, also with the phone locked, and beeps at the end. The same `key` again changes the text and never beeps a
   * second time. Without permission for notifications it beeps all the same. False when Android refuses: then nothing is
   * counted.
   */
  startRest(key: string, ms: number, title: string, text: string, overTitle: string): boolean;
  /** Stops the countdown, unless it is the one with this key. */
  stopRest(exceptKey: string | null): void;
  /** Replaces the daily reminders with a ReminderPlan as JSON. */
  setReminders(plan: string): Promise<void>;
  /** One at a time, in place of the one before, and of a daily reminder in the 2 hours after it. */
  remindAt(at: number, title: string, text: string): Promise<void>;
  /** From "Not this week": no reminders before this day, such as "2026-03-09". */
  quietUntil(): string | null;
  notificationsOn(): boolean;
  openSettings(page: 'notifications' | 'sleep'): void;
  /** Newest first. */
  problems(): PhoneProblem[];
  /** Whether the countdown was tapped since the last time this was asked, also when that opened the app. */
  takeOpenRest(): boolean;
  /** The countdown was tapped, for `takeOpenRest`. */
  addListener(event: 'onOpenRest', listener: () => void): { remove(): void };
}

/** Null where there is no Android. */
export default requireOptionalNativeModule<RestModule>('Rest');
