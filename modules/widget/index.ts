import { requireOptionalNativeModule } from 'expo';

/** The Kotlin side is in android/. It works out the days for today by itself, and writes nothing but what it is given. */
interface WidgetModule {
  /** Whether there is any widget on the home screen. */
  isPlaced(): boolean;
  /** Keeps a WidgetSnapshot as JSON and has the widget drawn again. Null forgets the last one. */
  setWidget(snapshot: string | null): Promise<void>;
  /** The button of the widget that opened the app, once for each tap. */
  takeTap(): 'start' | 'remind' | null;
  /** A button was tapped, for `takeTap`, or the first widget was put on the home screen. */
  addListener(event: 'onWidgetTap' | 'onWidgetPlaced', listener: () => void): { remove(): void };
}

/** Null where there is no Android. */
export default requireOptionalNativeModule<WidgetModule>('Widget');
