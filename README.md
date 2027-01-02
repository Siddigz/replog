# RepLog

An Android app for logging gym workouts. It suggests the next exercise, weight and reps, and says why.

[Install it](#install) · [What it does](#what-it-does) · [How a suggestion is chosen](#how-a-suggestion-is-chosen) · [How it is built](#how-it-is-built)

<table>
  <tr>
    <td><img src="docs/images/home.webp" width="220" alt="First screen: 2 days since the last workout, 2 of 3 workouts this week as plates on a bar, the last 12 weeks, and a large Start workout button"></td>
    <td><img src="docs/images/workout.webp" width="220" alt="A workout: days rested for five muscle groups, and three exercises to do next, each with its reason"></td>
    <td><img src="docs/images/exercise.webp" width="220" alt="Bench press: last time beside today, plates on the bar, weight and reps, and a large Log set button"></td>
    <td><img src="docs/images/stats.webp" width="220" alt="Stats: workouts this year, usual length, the last 12 weeks and the progress on the bench press"></td>
  </tr>
</table>

A personal project, made for one person. It has no accounts, works offline and keeps everything on the phone. All data in the pictures is
made up.

## What it does

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="docs/images/next.webp" width="270" alt="Do next, for any muscle: Barbell Bench Press, chest, 4 days ago. Barbell Squat, legs, 3 days ago. Low Row, middle back, 8 days ago"><br>
      <b>Suggestions, with the reason</b><br>
      Three exercises to do next, going by how long each muscle rested. Push, Pull or Legs narrows them down.
      Swipe one away, and the next best takes its place.
    </td>
    <td width="33%" valign="top">
      <img src="docs/images/log.webp" width="270" alt="After a set: a trophy beside 125 times 12, the next set filled in, and 84 seconds of rest left"><br>
      <b>One tap for a set</b><br>
      Weight and reps are filled in, going by last time. The rest timer starts by itself. A new record gets a trophy.
    </td>
    <td width="33%" valign="top">
      <img src="docs/images/lock.webp" width="270" alt="Lock screen with a notification: the rest that is left, and the next set, 115 pounds times 6"><br>
      <b>Rest timer on the lock screen</b><br>
      It counts down and shows the next set. The beep sounds over music, also with the phone locked.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/progress.webp" width="270" alt="Charts of the progress on the bench press, the workouts each week and the usual days"><br>
      <b>Stats</b><br>
      Progress on each exercise, workouts each week, usual days, body weight, and a calendar of every workout.
    </td>
    <td valign="top">
      <img src="docs/images/rested.webp" width="270" alt="Arms opened from the days rested: biceps 2 days ago, triceps 4 days ago"><br>
      <b>Days rested</b><br>
      Five muscle groups, the longest rested first. Tap one to see each of its muscles.
    </td>
    <td valign="top">
      <img src="docs/images/plates.webp" width="270" alt="A bar with a plate of 35 and one of 5 pounds on each side, above a weight of 125 pounds"><br>
      <b>Plates on the bar</b><br>
      Which plates go on each side. For a barbell it only suggests weights that the plates can make.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/gym.webp" width="270" alt="The list of machines at Gym A, each with a drawing and a tick"><br>
      <b>The machines of each gym</b><br>
      Each machine has its own history, since the same weight feels different on another one. The app can tell by location which gym you are at.
    </td>
    <td valign="top">
      <img src="docs/images/widget.webp" width="270" alt="The widget in two sizes: 2 days since your last workout, Monday and Tuesday as plates on a bar, 2 of 3 this week, Start workout and a bell for a reminder in 1 hour"><br>
      <b>A widget for the home screen</b><br>
      Days since the last workout, and a Start button. The large one adds the week and a reminder in 1 hour.
    </td>
    <td valign="top">
      <img src="docs/images/import.webp" width="270" alt="Looking through an import: each exercise with what it becomes"><br>
      <b>Import from another app</b><br>
      A FitNotes backup, or a CSV file from Strong or Hevy. One exercise at a time or all at once, and each can be taken back.
    </td>
  </tr>
</table>

It also reminds you to go, times holds such as a plank, lets you rename any exercise, and reads the name of a machine from a photo of its
label, on the phone itself.

## Your data

- **On the phone.** Each set is saved the moment it is logged. Everything can be exported to a file and restored from it.
- **Online only to look for a new version.** Nothing about you or your workouts is sent.
- **Location** is read only while the app is open, to know which gym you are at.
- **An online backup, if you set it up.** A copy of everything, with the places of your gyms, goes to your own free Cloudflare account. It is
  tested on a computer, but not yet on Cloudflare itself. [How it works](docs/backup.md).

## Install

1. On an Android phone with Android 14 or later, download `RepLog.apk` from the [latest release](https://github.com/Siddigz/replog/releases/latest).
2. Open it. Android asks to allow installing from there.

The app looks for a new version once a day on Wi-Fi, and installs it only after a tap. It needs a 64-bit ARM phone, which most are.

## How a suggestion is chosen

For a day without a focus such as Push:

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 380, "rankSpacing": 28, "nodeSpacing": 30}}}%%
flowchart TD
  A["What you did or added before, and this gym has or may have"] --> B["Score each muscle area: days rested against<br>its usual days, and how often you train it"]
  B --> C["Rested areas first, later after plenty of sets this week:<br>big muscles, then arms, then small ones"]
  C --> D["In an area: the muscle that rested longest,<br>and its exercises take turns"]
  D --> E{{"Is a main muscle never trained?"}}
  E -- "Yes" --> F["Two of these, and a common one marked New"]
  E -- "No" --> G["Three of these, each with its reason"]
```

The weight and reps come from the last time with that exercise. Only the heaviest set goes up:

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 380, "rankSpacing": 28, "nodeSpacing": 30}}}%%
flowchart TD
  A["The heaviest set of last time"] --> B{{"How long without this muscle?"}}
  B -- "Up to 2 weeks" --> C{{"Top of the rep range,<br>or 2 more than suggested?"}}
  B -- "2 to 4 weeks" --> D["The same again"]
  B -- "Over 4 weeks" --> E["70 to 90 % of the weight,<br>then back up in whole steps"]
  C -- "No" --> F["One more rep"]
  C -- "Yes" --> G["One step more weight"]
```

The [design decisions](docs/design.md#rules-in-short) have more on the rules.

## How it is built

One Expo project in strict TypeScript, with React Native for the screens and SQLite for the data. What has to go on while the app is closed,
such as the rest timer and the widget, is written in Kotlin.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 380, "rankSpacing": 28, "nodeSpacing": 30}}}%%
flowchart TD
  ui["Screens<br>src/app, src/ui"] --> view["What each screen shows<br>src/view"]
  ui --> device["What only a phone can do<br>src/device"]
  view --> core["The rules<br>src/core"]
  view --> data["Saving and files<br>src/data"]
  data --> core
  data --> db[("SQLite<br>on the phone")]
  device --> kotlin["Kotlin: rest, reminders,<br>widget, labels, updates<br>modules"]
  data -. "if set up" .-> server["Online backup<br>server"]
```

- **Rules apart from screens.** `src/core` and `src/view` use no React and no Expo, so they are tested in Node, with a real SQLite database.
- **Simulated training.** Tests play through eight weeks at the gym and take the first suggestion each time. Without a focus,
  chest, back, legs and shoulders must all have their turn at least once a week.
- **Random walks.** Made-up phones change things in random order, lose requests and replies, and sync with the real server code. In the end they
  must all be equal.
- **Licences are checked in the build.** It stops when the app contains a library that is not in its list of licences.

The [design decisions](docs/design.md) say what was chosen, what was not, and why.

## Build and test

The tests need Node 26 or later. The app also needs Java 17 and the Android SDK.

```sh
npm install
npm test
npm run typecheck
npm run apk
```

[More on building](docs/building.md): the signing key, releases, licences, and rebuilding the exercise library and its pictures.

## Later

A web version, which would also work on an iPhone. It is not started yet.

## Licence and credits

The code is under the [MIT License](LICENSE). What comes from others keeps its own licence:

- The drawings of the exercises, also in the pictures above, are from [Everkinetic](https://github.com/everkinetic/data), under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). They were recoloured, with the main muscle in red, and
  [keep that licence](assets/exercises/LICENSE.md).
- The exercises are from [free-exercise-db](https://github.com/yuhonas/free-exercise-db), which is in the public domain.
- The fonts are [Barlow](https://github.com/jpt/barlow), under the [SIL Open Font License](assets/fonts/OFL.txt).
- Labels are read with the models of [PP-OCRv6](https://github.com/PaddlePaddle/PaddleOCR) (Apache License 2.0) on
  [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT).
