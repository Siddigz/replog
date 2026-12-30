/**
 * A place to train without a gym. It is a row of `gyms`, and only this id tells it from one, so that every phone makes the
 * same. Nothing is there by itself, not even what is everywhere.
 */
export const HOME = { id: 'home', name: 'Home' };

export const isHome = (gymId: string | null): boolean => gymId === HOME.id;

/** What a gym is called. Home is called that whatever name its row has. */
export const gymName = (gym: { id: string; name: string }): string => (isHome(gym.id) ? HOME.name : gym.name);
