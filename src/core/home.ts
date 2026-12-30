/**
 * A place to train without a gym. It is a row of `gyms`, and only this id tells it from one, so that every phone makes the
 * same. Nothing is there by itself, not even what is everywhere.
 */
export const HOME = { id: 'home', name: 'Home' };

export const isHome = (gymId: string | null): boolean => gymId === HOME.id;
