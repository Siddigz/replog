# Building RepLog

How to build, release and change the app. What it does is in the [README](../README.md), and why it is made this way in the
[design decisions](design.md).

## Tests

They need Node 26 or later.

```sh
npm install
npm test
npm run typecheck
```

The tests of the online backup run the real server code on this computer, without a Cloudflare account. Random ones print a seed when
they fail, which repeats that run alone:

```sh
SEED=17 npx vitest run src/sync.walks.test.ts -t random
```

`scripts/test-android.sh` tests the few rules of the Kotlin code for the rest timer, the reminders and the widget without a phone, once `npm run apk` has run.

## The app

Building needs Java 17 and the Android SDK. This makes `RepLog.apk`, for Android 14 and later:

```sh
npm run apk
```

The first build makes a signing key in `keys/`, which git ignores. Keep a copy: without it, a new version cannot be installed over the
old one. An APK signed with another key than the one in `scripts/signer.sha256` is for trying out only: it can never update the app from
the releases page, and the build says so at the end.

In a development build (`npx expo start`), the address `replog://pieces` shows every building block of the screens at once. A release
build leaves that screen out.

The rest timer and the reminders go on while the app is closed or the phone is locked. That part is written in Kotlin, in
`modules/rest`. It shows and times what the app gives it; the rules and texts are in `src/view`.

The widget for the home screen is in `modules/widget`. It shows the days since the last workout, and in the large size the week as plates
on a bar, the weekly goal and "1 h" for a reminder. `src/view/widget.ts` gives it a small snapshot after each change: the days with a workout,
the goal and the workout in progress. From those dates Kotlin works out what to show, also at midnight and after a restart of the phone. It
never opens the database, starts no JavaScript and never plans the reminders. `Drawing.kt` draws its words and plates as pictures, because a
widget cannot use the fonts of its app.

## Releases

The app looks for a newer version among the [releases](https://github.com/Siddigz/replog/releases) of this repository:
once a day on Wi-Fi, and when "Check for updates" is pressed in Settings. It installs one only after "Close and update".
To make a release:

1. Raise `versionCode` in `app.json`. It is the only version number, and version 4 becomes the release `v4`.
2. Commit it and bring it into `main` on GitHub. A commit that is not in `origin/main` is refused.
3. Try it. This runs the tests, builds and signs the APK, and checks its signing key. Then it installs the last release on an emulator,
   puts in 480 made-up sets, updates it, and checks that the app opens and has kept them. For the first release, the new APK is
   installed over itself. At the end it shows what it would publish.

   ```sh
   npm run release -- "What changed, as the app will show it"
   ```

4. Run it again with `--publish` at the end. If the upload fails, delete the draft that it can leave on GitHub before the next try.

It needs:

- **The [GitHub command line](https://cli.github.com)**, signed in.
- **The signing key** whose certificate is in `scripts/signer.sha256`, also for the first release. After that, the key is compared with the one of
  the last release too. In a copy of this project with a key of its own, put the SHA-256 of that certificate there.
- **An emulator** named `replog` in `.android-home/avd`. It has to allow `adb root`, which images with Google Play do not. It is for
  tests only: RepLog and its data are removed from it.

A phone never goes back to an older version, so a broken release is fixed by a newer one.

## Changing the tables

The database changes with a new list in `MIGRATIONS` in `src/data/schema.ts`. Files that were exported before must still be restored. So when
tables or columns change, `src/data/backupVersions.ts` and its fixtures need three steps:

1. Raise `VERSION`, and write in `COLUMNS` what the database has now.
2. Add a step at the end of `STEPS` that brings a file of the version before up to this one.
3. Keep a small made-up export as `src/data/fixtures/backup-v<VERSION>.json`, and leave the older ones as they are.

The tests fail when one of these is forgotten.

## Licences of what the app contains

The app lists the licence of every library in it, under Settings, Credits. The list is `src/library/licences.json`, and
`npm run apk` compares it with what the build really contains:

- **The list changed:** the build writes the new one and stops. Look at the difference, commit it and build again.
- **A native library is unknown:** the build stops and names it. Add it to `scripts/nativeLicences.ts`, with the licence
  from its POM, and its text to `scripts/licences/` if it has one of its own.
- **A licence is new:** the build stops and names it. Read it, then add it to `ACCEPTED` in `scripts/licenceRules.ts`.

## Reading labels

It uses the models of [PP-OCRv6](https://github.com/PaddlePaddle/PaddleOCR) (Apache License 2.0) on
[ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT). [How it works and how to take it out](../modules/labels/README.md).

## Online backup

The app will send changes to a Cloudflare Worker with a D1 database, in `server/`. It is written and tested, but not online, and the
app does not use it yet. [How it works and how to set it up](backup.md).

## Exercise library

The bundled exercises come from [free-exercise-db](https://github.com/yuhonas/free-exercise-db),
which is in the public domain. `src/library/picks.json` lists the ones included, most common first,
with any clearer names. An exercise that the source lacks is written there in full.
`src/library/parts.json` says which part of the chest or the shoulders an exercise works, for the suggestions.

To rebuild `src/library/exercises.json` after changing the picks, download the source's
`dist/exercises.json` and run:

```sh
node scripts/build-library.ts path/to/exercises.json
```

It counts each correction of an exercise in `revised`, and keeps the counts in `src/library/revisions.json`, also of exercises that were taken out. By that number the app takes it on phones that have the exercise already,
unless something about the exercise was changed there, such as its note or its rest. The kind and the measure of an exercise cannot be corrected.

## Exercise pictures

The drawings come from [Everkinetic](https://github.com/everkinetic/data) and are shared under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). They were recoloured for the dark
screens, with the main muscle in red. `src/library/pictures.json` says which drawing each exercise
uses, where the red goes, which gaps are see-through, whether lists show the end position, and which part of it
(`crop`) where the one chosen around the red is not clear.
Exercises that the source has no drawing for show their equipment, drawn in
`scripts/build-pictures.ts`. So do exercises added in the app.

To rebuild `assets/exercises/` and `src/ui/pictures.ts` after changing it, run this with a folder
outside the project. The original drawings are downloaded there if they are missing:

```sh
node scripts/build-pictures.ts path/to/drawings
```

## FitNotes import

In the app: Settings, "Import a file". Every exercise is shown with what it becomes before anything is saved, and the
whole import can be taken back in Settings.

To see what a FitNotes backup would import and how its exercise names match the library, without
saving anything:

```sh
node scripts/try-fitnotes.ts path/to/backup.fitnotes
```
