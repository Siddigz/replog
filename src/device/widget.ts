import Widget from '../../modules/widget';
import type { WidgetSnapshot } from '../view/widget';

/** Hands the widget on the home screen what to show from now on. */
export async function showOnWidget(snapshot: WidgetSnapshot): Promise<void> {
  await Widget?.setWidget(JSON.stringify(snapshot));
}

/** The button of the widget that was tapped, also when that opened the app. Once for each tap. */
export const takeWidgetTap = () => Widget?.takeTap() ?? null;

/** Calls `listener` when there is a tap to take. Gives back what ends that. */
export function onWidgetTap(listener: () => void): () => void {
  const subscription = Widget?.addListener('onWidgetTap', listener);
  return () => subscription?.remove();
}
