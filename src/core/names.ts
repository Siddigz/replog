import library from '../library/exercises.json';

/** For sorting by name. One for all, since a phone takes long to make one for each comparison. */
export const byName = new Intl.Collator('en').compare;

const IN_REPLOG = new Map(library.map(({ id, name }) => [id, name]));

/** What RepLog calls an exercise, whatever the owner made of it. Null for one that did not come with RepLog. */
export const repLogName = (id: string): string | null => IN_REPLOG.get(id) ?? null;

/** What an exercise can be found by: its name, and RepLog's if that is another one. */
export const bothNames = ({ id, name }: { id: string; name: string }): string[] => [...new Set([name, repLogName(id) ?? name])];
