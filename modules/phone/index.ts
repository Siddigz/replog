import { NativeModule, requireNativeModule } from 'expo';

export type Page = 'notifications' | 'location' | 'updates' | 'battery';

/** What the phone allows the app, and where the owner changes that. It asks for nothing. */
declare class Phone extends NativeModule {
  /** Whether Android shows the notifications of this app. */
  hasNotifications(): boolean;
  /** Whether Android leaves the battery use of this app alone. */
  isUnrestricted(): boolean;
  /** Opens the page of Android's settings, or that of the app when this phone has none of its own. */
  open(page: Page): void;
}

export default requireNativeModule<Phone>('Phone');
