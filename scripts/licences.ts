// Writes src/library/licences.json, the licence texts of everything in the APK, from what the last release build put in it.
// scripts/build-apk.sh runs it. Usage: node scripts/licences.ts [the build folder of the app]
// Stops when the file was out of date, since that APK has the old one.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { groupsIn, listOf, nativesIn, packagesIn, textOf, tidy } from './licenceRules.ts';
import type { Entry, Package } from './licenceRules.ts';
import { AUTHORS, NATIVE } from './nativeLicences.ts';

const build = resolve(process.argv[2] ?? join(import.meta.dirname, '../android/app/build'));
process.chdir(join(import.meta.dirname, '..'));

const LIST = 'src/library/licences.json';
const read = (file: string) => readFileSync(file, 'utf8');
const byHand = (file: string) => join('scripts/licences', file);

function ofPackage(folder: string): Entry {
  const about = JSON.parse(read(join(folder, 'package.json'))) as Package;
  const files = readdirSync(folder).filter((file) => /^(licen[sc]e|copying|notice)\b/i.test(file)).sort();
  const standard = (licence: string) => (existsSync(byHand(`${licence}.txt`)) ? read(byHand(`${licence}.txt`)) : null);
  const text = textOf(about, files.map((file) => read(join(folder, file))), standard, AUTHORS);
  return { name: about.name, licence: String(about.license), text };
}

function run(): string | null {
  const { sources } = JSON.parse(read(join(build, 'generated/sourcemaps/react/release/index.android.bundle.map'))) as { sources?: string[] };
  const packages = packagesIn(sources ?? []);
  if (!packages.length) return 'There are no packages in the source map. Did Metro change how it writes it?';
  const natives = nativesIn(NATIVE, groupsIn(read(join(build, 'outputs/sdk-dependencies/release/sdkDependencies.txt'))), packages);
  const list = listOf([
    ...packages.map(ofPackage),
    ...natives.map(({ name, licence, text, notice }) => (
      { name, licence, ...(notice && { notice: tidy(read(byHand(notice))) }), text: tidy(read(byHand(text))) })),
  ]);

  const json = `${JSON.stringify(list, null, 1)}\n`;
  if (existsSync(LIST) && read(LIST) === json) return null;
  writeFileSync(LIST, json);
  return `The licences in the app were out of date. Look at the new ${LIST}, commit it and build again.`;
}

let problem: string | null;
try {
  problem = run();
} catch (error) {
  problem = error instanceof Error ? error.message : String(error);
}
if (problem) {
  console.error(`\nNo APK. ${problem}`);
  process.exit(1);
}
