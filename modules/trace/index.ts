import { NativeModule, requireOptionalNativeModule } from 'expo';

/** The last things that happened in the app, in a small file on this phone. The app sends it nowhere by itself. */
declare class Trace extends NativeModule {
  /** Adds a line, with the time. It is written on a thread of its own, and is there after the app was closed by force. */
  note(line: string): void;
  /** To call every second, with how many sheets are open. When it stops coming, or a window without a sheet stays, that is noted. */
  alive(sheets: number): void;
  /** The lines, oldest first. */
  read(): Promise<string[]>;
}

/** Null where there is no Android. */
export default requireOptionalNativeModule<Trace>('Trace');
