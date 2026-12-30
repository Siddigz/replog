// What suggestNext goes by at a place, for the screen of a workout and for the reminders, so that both say the same.
import { HOME, isHome } from '../core/home';
import type { NextInput } from '../core/next';
import type { LocalDate } from '../core/types';
import type { Store } from '../data/store';

type AtPlace = Pick<NextInput, 'all' | 'available' | 'unsure' | 'added' | 'fresh'>;

const BEGINNING: LocalDate = '0000-01-01';

/** `atHome` is what was added at Home. */
export function choicesAt(gymId: string | null, { all, available, list: { added, hidden, made }, atHome, places }: {
  all: NextInput['all'];
  available: NextInput['available'];
  list: Awaited<ReturnType<Store['listAt']>>;
  atHome: Set<string>;
  places: Awaited<ReturnType<Store['placesOf']>>;
}): AtPlace {
  const here = new Set(available.map(({ id }) => id));
  /** On the list of Home, and neither done at a gym nor put on the list of this one, so it is not suggested at a gym. */
  const isOnlyHome = (id: string): boolean => atHome.has(id) && !added.has(id) && ![...places.get(id) ?? []].some((place) => place !== null && !isHome(place));
  const elsewhere = isHome(gymId) ? [] : all.filter(({ id }) => !hidden.has(id) && !isOnlyHome(id));
  return {
    all, available: isHome(gymId) ? available : available.filter(({ id }) => !isOnlyHome(id)),
    unsure: elsewhere.filter(({ id }) => !here.has(id) && places.get(id)?.has(null)),
    added: new Set([...made, ...added]), fresh: elsewhere,
  };
}

/** For a workout that is still to be started there. */
export async function readNextStart(store: Store, gymId: string | null): Promise<AtPlace & Pick<NextInput, 'done' | 'current' | 'workouts'>> {
  const [all, available, list, { added: atHome }, places, done, starts] = await Promise.all([
    store.candidates(), store.availableAt(gymId), store.listAt(gymId), store.listAt(HOME.id), store.placesOf(), store.done(BEGINNING), store.workoutStarts(),
  ]);
  return { ...choicesAt(gymId, { all, available, list, atHome, places }), done, current: [], workouts: starts.length };
}
