import Widget from '../../modules/widget';
import type { WidgetSnapshot } from '../view/widget';

export const isWidgetPlaced = (): boolean => Widget?.isPlaced() ?? false;

/** Hands the widget on the home screen what to show from now on. Null forgets that, for when there is no widget. */
export async function showOnWidget(snapshot: WidgetSnapshot | null): Promise<void> {
  await Widget?.setWidget(snapshot && JSON.stringify(snapshot));
}

/** The button of the widget that was tapped, also when that opened the app. Once for each tap. */
export const takeWidgetTap = () => Widget?.takeTap() ?? null;

/** Calls `listener` when there is a tap to take. Gives back what ends that. */
export const onWidgetTap = (listener: () => void) => listen('onWidgetTap', listener);

/** Calls `listener` when the first widget is put on the home screen. Gives back what ends that. */
export const onWidgetPlaced = (listener: () => void) => listen('onWidgetPlaced', listener);

function listen(event: 'onWidgetTap' | 'onWidgetPlaced', listener: () => void): () => void {
  const subscription = Widget?.addListener(event, listener);
  return () => subscription?.remove();
}
