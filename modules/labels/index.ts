import { requireNativeModule } from 'expo';
import type { LabelLine } from '../../src/core/labels';

interface Labels {
  /** Opens the phone's camera app and gives the text in the photo, or null when no photo was taken. */
  photographLabel(): Promise<LabelLine[] | null>;
}

/** Fails when the app was built without it. */
export const labels = () => requireNativeModule<Labels>('Labels');
