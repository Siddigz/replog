# RepLog

A personal gym app for logging workouts. It is in development: workouts can be logged in the Android app,
exercises can be found, added and set up, each gym has a list of its machines, and Home has what is done without a gym.
It beeps when a rest is over and can remind you to go. Stats has charts and every earlier workout, whose sets can be
corrected. Everything can be exported, restored, and imported from FitNotes. The online backup comes next.

## Tests

The tests and scripts need Node 26 or later.

```sh
npm install
npm test
npm run typecheck
```

The tests of the online backup run the real server code on this machine, without a Cloudflare account.
Random ones print a seed when they fail, which repeats that run alone:

```sh
SEED=17 npx vitest run src/sync.walks.test.ts -t random
```

## Android app

Building needs Java 17 and the Android SDK. This makes `RepLog.apk`, for Android 14 and later:

```sh
npm run apk
```

The first build makes a signing key in `keys/`, which git ignores. Keep a copy: without it, a new version cannot be
installed over the old one.

The app asks for the location the first time you save where a gym is. It then chooses that gym when you open the app
there. The location is only read while the app is open.

### Releases

The app looks for a newer version among the [releases](https://github.com/Siddigz/replog/releases) of this repository:
once a day on Wi-Fi, and when "Check for updates" is pressed in Settings. It installs one only after "Close and update".
The repository has to be public for that. To make a release:

1. Raise `versionCode` in `app.json`. It is the only version number, and version 4 becomes the release `v4`.
2. Commit and push.
3. Try it. This runs the tests, builds and signs the APK, compares its signing key with that of the last release, installs it
   over the last release on an emulator, and shows what it would publish. It needs the
   [GitHub command line](https://cli.github.com), signed in, and the emulator `replog` in `.android-home/avd`, which is for tests
   only: RepLog and its data are removed from it.

   ```sh
   npm run release -- "What changed, as the app will show it"
   ```

4. Run it again with `--publish` at the end.

A phone never goes back to an older version, so a broken release is fixed by a newer one.

In a development build (`npx expo start`), the address `replog://pieces` shows every building block of the screens at
once. A release build leaves that screen out.

The rest timer and the reminders go on while the app is closed or the phone is locked. That part is written in Kotlin,
in `modules/rest`. It shows and times what the app gives it; the rules and texts are in `src/view`.
`scripts/test-android.sh` tests its own few rules without a phone, once `npm run apk` has run.

The fonts are [Barlow](https://github.com/jpt/barlow), under the [SIL Open Font License](assets/fonts/OFL.txt).

## Licences of what the app contains

The app lists the licence of every library in it, under Settings, Credits. The list is `src/library/licences.json`, and
`npm run apk` compares it with what the build really contains:

- **The list changed:** the build writes the new one and stops. Look at the difference, commit it and build again.
- **A native library is unknown:** the build stops and names it. Add it to `scripts/nativeLicences.ts`, with the licence
  from its POM, and its text to `scripts/licences/` if it has one of its own.
- **A licence is new:** the build stops and names it. Read it, then add it to `ACCEPTED` in `scripts/licenceRules.ts`.

## Reading labels

As a trial, the name of a machine can be read from a photo of its label, on the phone itself. The photo is deleted before
it is read. It uses the models of [PP-OCRv6](https://github.com/PaddlePaddle/PaddleOCR) (Apache License 2.0) on
[ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT). [How it works and how to take it out](modules/labels/README.md).

## Online backup

Changes are saved on the device first and then sent to a Cloudflare Worker with a D1 database, in `server/`.
It is not online yet. [How it works and how to set it up](docs/backup.md).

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
