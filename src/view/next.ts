// What suggestNext goes by at a place, for the screen of a workout and for the reminders, so that both say the same.
import { HOME, isHome } from '../core/home';
import type { NextInput } from '../core/next';
import type { LocalDate } from '../core/types';
import type { Store } from '../data/store';

type AtPlace = Pick<NextInput, 'all' | 'available' | 'unsure' | 'added' | 'fresh' | 'away'>;

const BEGINNING: LocalDate = '0000-01-01';

type List = Awaited<ReturnType<Store['listAt']>>;

type DoneAt = Awaited<ReturnType<Store['placesOf']>>;

/** Whether one that is `atHome` is kept away from a gym: it is not on the list of that gym, `added`, and was not done there. */
const isKeptFrom = (id: string, gymId: string | null, { atHome, added, places }: { atHome: ReadonlySet<string>; added: ReadonlySet<string>; places: DoneAt }): boolean => (
  !isHome(gymId) && atHome.has(id) && !added.has(id) && !(gymId !== null && places.get(id)?.has(gymId)));

/** The same for what an import put at Home only, which the settings of an exercise say too. Gives those of the gyms. */
export async function gymsKeptFrom(store: Store, exerciseId: string, gymIds: string[]): Promise<Set<string>> {
  const { imported: atHome } = await store.listAt(HOME.id);
  if (!atHome.has(exerciseId)) return new Set();
  const places = await store.placesOf();
  const all = await Promise.all(gymIds.map(async (id) => (isKeptFrom(exerciseId, id, { atHome, added: (await store.listAt(id)).added, places }) ? [id] : [])));
  return new Set(all.flat());
}

/** `list` is that of the place, and `home` that of Home. */
export function choicesAt(gymId: string | null, { all, available, list: { added, hidden, made }, home, places }: {
  all: NextInput['all'];
  available: NextInput['available'];
  list: List;
  home: Pick<List, 'added' | 'imported'>;
  places: DoneAt;
}): AtPlace {
  const here = new Set(available.map(({ id }) => id));
  /** Null is a workout without a gym, which can have been at one. */
  const donePlaces = (id: string) => [...places.get(id) ?? []].filter((place) => !isHome(place));
  /**
   * On the list of Home as an import put it there, or never done anywhere else. Such a one is not suggested at a gym, unless it is on
   * the list of that gym or was done there.
   */
  const isKeptHome = (id: string): boolean => isKeptFrom(id, gymId, { atHome: home.imported, added, places })
    || (donePlaces(id).length === 0 && isKeptFrom(id, gymId, { atHome: home.added, added, places }));
  const kept = new Set(all.map(({ id }) => id).filter(isKeptHome));
  const elsewhere = isHome(gymId) ? [] : all.filter(({ id }) => !hidden.has(id) && !kept.has(id));
  return {
    all, available: available.filter(({ id }) => !kept.has(id)),
    unsure: elsewhere.filter(({ id }) => !here.has(id) && donePlaces(id).length > 0),
    added: new Set([...made, ...added].filter((id) => !kept.has(id))), fresh: elsewhere,
    away: new Set([...kept].filter((id) => donePlaces(id).every((place) => place === null))),
  };
}

/** For a workout that is still to be started there. */
export async function readNextStart(store: Store, gymId: string | null): Promise<AtPlace & Pick<NextInput, 'done' | 'sets' | 'current' | 'workouts' | 'notYet'>> {
  const [all, available, list, home, places, done, starts, notYet, sets] = await Promise.all([
    store.candidates(), store.availableAt(gymId), store.listAt(gymId), store.listAt(HOME.id), store.placesOf(), store.done(BEGINNING), store.workoutStarts(),
    store.daysBeforeImport(), store.doneLately(),
  ]);
  return { ...choicesAt(gymId, { all, available, list, home, places }), done, sets, current: [], workouts: starts.length, notYet };
}
