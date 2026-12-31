import { requireOptionalNativeModule } from 'expo';

/** The Kotlin side is in android/. It works out the days for today by itself, and writes nothing but what it is given. */
interface WidgetModule {
  /** Keeps a WidgetSnapshot as JSON and draws the widget again. */
  setWidget(snapshot: string): Promise<void>;
  /** The button of the widget that opened the app, once for each tap. */
  takeTap(): 'start' | 'remind' | null;
  /** A button was tapped, for `takeTap`. */
  addListener(event: 'onWidgetTap', listener: () => void): { remove(): void };
}

/** Null where there is no Android. */
export default requireOptionalNativeModule<WidgetModule>('Widget');
