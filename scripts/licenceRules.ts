// What licences.ts goes by, apart from reading the files of a build.

/** A library whose text is looked up by hand. */
export interface Native {
  name: string;
  /** As in https://spdx.org/licenses where it is there. */
  licence: string;
  /** The Maven groups it comes with, or the npm packages that have it inside. `androidx.*` is all that start so. */
  in: string[];
  /** Files, from scripts/licences. A notice goes above a text that others have as well. */
  text: string;
  notice?: string;
}

export interface Entry {
  name: string;
  licence: string;
  notice?: string;
  text: string;
}

/** What the app reads. `text` is a place in `texts`. */
export interface Licences {
  texts: string[];
  libraries: (Omit<Entry, 'text'> & { text: number })[];
}

/** The part of a package.json that says whose it is. */
export interface Package {
  name: string;
  license?: unknown;
  author?: string | { name?: string };
}

const compare = (a: string, b: string) => a.localeCompare(b, 'en');

/** Line ends and the space around a text do not make it another one. */
export const tidy = (text: string) => text.replaceAll('\r\n', '\n').replace(/^(\s*\n)+/, '').trimEnd();

/** The folders of the packages among the files that a source map names. */
export function packagesIn(sources: string[]): string[] {
  const found = sources.flatMap((source) => /^\/(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(source)?.[1] ?? []);
  return [...new Set(found)].sort();
}

/** The text of an npm package, from the licence files in it. `standard` gives the text of a licence without a name in it. */
export function textOf(
  { name, license, author }: Package, files: string[], standard: (licence: string) => string | null, authors: Record<string, string> = {},
): string {
  if (typeof license !== 'string') throw new Error(`${name} does not say which licence it has. Look it up, and list it in scripts/nativeLicences.ts.`);
  if (files.length) return files.map(tidy).join('\n\n');

  const text = standard(license);
  if (text === null) throw new Error(`${name} has no licence file. Put the standard text of ${license} in scripts/licences/${license}.txt.`);
  const named = typeof author === 'string' ? author.replace(/\s*[<(].*$/, '') : author?.name;
  const known = named || Object.entries(authors).find(([start]) => name.startsWith(start))?.[1];
  if (!known) throw new Error(`${name} has no licence file and names no author. Add them to AUTHORS in scripts/nativeLicences.ts.`);
  return `Copyright (c) ${known}\n\n${tidy(text)}`;
}

/** The Maven groups in the dependency list that Gradle writes. */
export function groupsIn(list: string): string[] {
  const groups = [...list.matchAll(/^\s*groupId: "(.+)"$/gm)].map(([, group = '']) => group);
  if (!groups.length) throw new Error('There are no libraries in the dependency list. Did Gradle change how it writes it?');
  return [...new Set(groups)].sort();
}

/** The libraries of the list by hand that are in this build. Fails when the build has one that the list lacks. */
export function nativesIn(natives: Native[], groups: string[], packages: string[]): Native[] {
  const covers = (part: string, whole: string) => (part.endsWith('*') ? whole.startsWith(part.slice(0, -1)) : whole === part);
  const unknown = groups.filter((group) => !natives.some((native) => native.in.some((part) => covers(part, group))));
  if (unknown.length) {
    throw new Error(`No licence is known for ${unknown.join(', ')}. Look it up in the library's POM and add it to scripts/nativeLicences.ts.`);
  }
  const all = [...groups, ...packages.map((folder) => folder.slice(folder.lastIndexOf('node_modules/') + 'node_modules/'.length))];
  return natives.filter((native) => native.in.some((part) => all.some((whole) => covers(part, whole))));
}

/** In order of name, with equal texts once. */
export function listOf(entries: Entry[]): Licences {
  const texts: string[] = [];
  const libraries: Licences['libraries'] = [];
  const seen = new Set<string>();
  for (const { text, ...entry } of entries.toSorted((a, b) => compare(a.name, b.name) || compare(a.text, b.text))) {
    const key = JSON.stringify([entry, text]);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!texts.includes(text)) texts.push(text);
    libraries.push({ ...entry, text: texts.indexOf(text) });
  }
  return { texts, libraries };
}
