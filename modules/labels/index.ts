import { requireNativeModule } from 'expo';
import type { LabelLine } from '../../src/core/labels';

/**
 * Opens the phone's camera app and gives the text in the photo, or null when no photo was taken. The photo is deleted
 * before the text is read, and nothing leaves the phone.
 */
export const photographLabel = (): Promise<LabelLine[] | null> => (
  requireNativeModule<{ photographLabel(): Promise<LabelLine[] | null> }>('Labels').photographLabel()
);
