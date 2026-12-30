import type { LocalDate } from '../core/types';
import { dayTarget } from '../view/past';
import { useApp } from './app';
import { useGo } from './go';

/** Opens a day with a workout, or the workout in progress when that is the only one. */
export function useOpenDay(): (date: LocalDate) => Promise<void> {
  const app = useApp();
  const go = useGo();
  return (date) => go(async () => {
    const target = await dayTarget(app.store, date, app.now(), app.timeZone);
    return 'date' in target ? { pathname: '/day', params: target } : { pathname: '/workout', params: { id: target.workoutId } };
  });
}
