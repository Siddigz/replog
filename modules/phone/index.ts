import { NativeModule, requireOptionalNativeModule } from 'expo';

/** `sleep` is Samsung's list of apps that it never puts to sleep. */
export type Page = 'notifications' | 'location' | 'updates' | 'battery' | 'sleep';

/** What the phone allows the app, and where the owner changes that. */
declare class Phone extends NativeModule {
  /** Whether Android shows the notifications of this app. */
  hasNotifications(): boolean;
  /** The ids of the kinds of notifications that the owner switched off by themselves. */
  silencedKinds(): string[];
  /** Whether Android leaves the battery use of this app alone. */
  isUnrestricted(): boolean;
  /**
   * Opens the page of Android's settings, or that of the app when this phone has none of its own. For `battery` Android asks
   * whether to allow it, unless it is allowed already.
   */
  open(page: Page): void;
  /**
   * Lets the owner choose an app for a file, given by its content address. True once one was chosen. False when the list was
   * closed or another file was shared meanwhile.
   * What that app then does with it, nobody can tell.
   */
  share(uri: string, mimeType: string, title: string): Promise<boolean>;
}

/** Null where there is no Android. */
export default requireOptionalNativeModule<Phone>('Phone');
