import { NativeModule, requireNativeModule } from 'expo';

type Events = {
  /** Android asks the owner to confirm. */
  asking(): void;
};

declare class Updater extends NativeModule<Events> {
  /** The name Android knows this app by. */
  readonly app: string;
  /** The versionCode of this app. */
  readonly version: number;
  /** On a network without a data limit that is not a mobile one. */
  isOnWifi(): boolean;
  /** Whether the owner has let this app install apps, in the settings of Android. */
  isAllowed(): boolean;
  /** What an APK says about itself, or null when it is not a whole one. */
  readApk(path: string): Promise<{ app: string; version: number } | null>;
  /** Hands an APK to Android, in place of an earlier one. A failure has the code STORAGE. */
  prepare(path: string): Promise<void>;
  /**
   * Installs it over this app. Android closes the app when that works, so usually only a failure comes back, with
   * the code DECLINED, STORAGE or REFUSED.
   */
  commit(): Promise<void>;
  /** Shows Android's question again, when the owner left it without an answer. */
  askAgain(): void;
  /** Takes the APK back, unless Android is installing it already, and stops listening to what Android says about it. */
  discard(): void;
}

export default requireNativeModule<Updater>('Updater');
