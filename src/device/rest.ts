import Rest from '../../modules/rest';
import type { RestOrder } from '../view/restNotice';

/** Has the phone count the rest, or stop. True when it will beep at the end, also while it is locked. */
export function tellPhone(order: RestOrder): boolean {
  if (!Rest) return false;
  try {
    if ('stopAllBut' in order) {
      Rest.stopRest(order.stopAllBut);
      return false;
    }
    const { key, ms, title, text } = order.start;
    return Rest.startRest(key, ms, title, text, 'Rest over');
  } catch {
    return false;
  }
}

/** Whether the countdown was tapped, also when that opened the app. True once for each tap. */
export const takeOpenRest = (): boolean => Rest?.takeOpenRest() ?? false;

/** Calls `listener` when there is a tap to take. Gives back what ends that. */
export function onOpenRest(listener: () => void): () => void {
  const subscription = Rest?.addListener('onOpenRest', listener);
  return () => subscription?.remove();
}
