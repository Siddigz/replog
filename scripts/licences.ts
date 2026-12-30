// Writes src/library/licences.json, the licence texts of everything in the APK, from what the last release build put in it.
// scripts/build-apk.sh runs it. Usage: node scripts/licences.ts [the build folder of the app]
// Stops when the file was out of date, since that APK has the old one.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LIST, autolinkedIn, groupsIn, listOf, nativesIn, packagesIn, problemOf, textOf, tidy } from './licenceRules.ts';
import type { Entry, ExpoModules, Package, ReactNativeConfig } from './licenceRules.ts';
import { AUTHORS, NATIVE } from './nativeLicences.ts';

const build = resolve(process.argv[2] ?? join(import.meta.dirname, '../android/app/build'));
process.chdir(join(import.meta.dirname, '..'));

const read = (file: string) => readFileSync(file, 'utf8');
const byHand = (file: string) => join('scripts/licences', file);

function ofPackage(folder: string): Entry {
  const about = JSON.parse(read(join(folder, 'package.json'))) as Package;
  const files = readdirSync(folder).filter((file) => /^(licen[sc]e|copying|notice)\b/i.test(file)).sort();
  const standard = (licence: string) => (existsSync(byHand(`${licence}.txt`)) ? read(byHand(`${licence}.txt`)) : null);
  const text = textOf(about, files.map((file) => read(join(folder, file))), standard, AUTHORS);
  return { name: about.name, licence: String(about.license), text };
}

const autolinking = (...args: string[]) => (
  JSON.parse(execFileSync('npx', ['--no-install', 'expo-modules-autolinking', ...args, '--platform', 'android', '--json'], { encoding: 'utf8' })) as unknown);

function run(): string | null {
  const { sources } = JSON.parse(read(join(build, 'generated/sourcemaps/react/release/index.android.bundle.map'))) as { sources?: string[] };
  const bundled = packagesIn(sources ?? []);
  const autolinked = packagesIn(
    autolinkedIn(autolinking('resolve') as ExpoModules, autolinking('react-native-config') as ReactNativeConfig, process.cwd()));
  const packages = [...new Set([...bundled, ...autolinked])];
  const natives = nativesIn(NATIVE, groupsIn(read(join(build, 'outputs/sdk-dependencies/release/sdkDependencies.txt'))), packages);
  const list = listOf([
    ...packages.map(ofPackage),
    ...natives.map(({ name, licence, text, notice }) => (
      { name, licence, ...(notice && { notice: tidy(read(byHand(notice))) }), text: tidy(read(byHand(text))) })),
  ]);

  const { json, problem } = problemOf(existsSync(LIST) ? read(LIST) : null, list);
  if (problem) writeFileSync(LIST, json);
  return problem;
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
