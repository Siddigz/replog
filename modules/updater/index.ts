import { NativeModule, requireNativeModule } from 'expo';

type Events = {
  /** `share` of the file handed to Android, and `isAsking` from when Android asks the owner to confirm. */
  progress(event: { share: number; isAsking: boolean }): void;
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
  /**
   * Installs an APK over this app. Android closes the app when that works, so usually only a failure comes back, with
   * the code DECLINED, STORAGE or REFUSED.
   */
  install(path: string): Promise<void>;
  /** Shows Android's question again, when the owner left it without an answer. */
  askAgain(): void;
}

export default requireNativeModule<Updater>('Updater');
