# RepLog

An Android app for logging gym workouts. It suggests the next exercise, weight and reps, and says why.

<table>
  <tr>
    <td><img src="docs/images/home.webp" width="220" alt="First screen: 2 days since the last workout, 2 of 3 workouts this week as plates on a bar, the last 12 weeks, and a large Start workout button"></td>
    <td><img src="docs/images/workout.webp" width="220" alt="A workout: days rested for five muscle groups, and three exercises to do next, each with its reason"></td>
    <td><img src="docs/images/exercise.webp" width="220" alt="Bench press: last time beside today, plates on the bar, weight and reps, and a large Log set button"></td>
    <td><img src="docs/images/stats.webp" width="220" alt="Stats: workouts this year, usual length, the last 12 weeks and the progress on the bench press"></td>
  </tr>
</table>

It is a personal project, made for one person: there are no accounts and no other users. It is still in development. All data in the
pictures is made up.

## What it does

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="docs/images/next.webp" width="270" alt="Do next, for any muscle: Barbell Bench Press, chest, 4 days ago. Barbell Squat, legs, 3 days ago. Low Row, middle back, 8 days ago"><br>
      <b>Suggestions, with the reason</b><br>
      Three exercises to do next, going by how long each muscle rested. Push, Pull, Legs and more narrow them down.
      Swipe one away for now, and the next best takes its place.
    </td>
    <td width="33%" valign="top">
      <img src="docs/images/log.webp" width="270" alt="After a set: a trophy beside 125 times 12, the next set filled in, and 84 seconds of rest left"><br>
      <b>One tap for a set</b><br>
      Weight and reps are filled in, going by last time. Then the rest timer runs. A new record gets a trophy.
    </td>
    <td width="33%" valign="top">
      <img src="docs/images/lock.webp" width="270" alt="Lock screen with a notification: the rest that is left, and the next set, 115 pounds times 6"><br>
      <b>Rest timer on the lock screen</b><br>
      It counts down there and shows the next set. The beep sounds over music, also with the phone locked.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/progress.webp" width="270" alt="Charts of the progress on the bench press, the workouts each week and the usual days"><br>
      <b>Stats</b><br>
      Progress on each exercise, workouts each week, usual days and times, body weight, and every earlier workout.
    </td>
    <td valign="top">
      <img src="docs/images/rested.webp" width="270" alt="Arms opened from the days rested: biceps 2 days ago, triceps 4 days ago"><br>
      <b>Days rested</b><br>
      Five muscle groups, the longest rested first. A tap on one shows when each of its muscles was last trained.
    </td>
    <td valign="top">
      <img src="docs/images/plates.webp" width="270" alt="A bar with a plate of 35 and one of 5 pounds on each side, above a weight of 125 pounds"><br>
      <b>Plates on the bar</b><br>
      Shows which plates go on each side. For a barbell it only suggests weights that the plates can make.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/gym.webp" width="270" alt="The list of machines at Gym A, each with a drawing and a tick"><br>
      <b>The machines of each gym</b><br>
      The app can choose the gym by location when it opens. Each machine has its own history, since the same weight feels different on another one.
    </td>
    <td valign="top">
      <img src="docs/images/label.webp" width="270" alt="Adding a machine: the name Incline Chest Press read from a photo, with likely types under it"><br>
      <b>Reading a label (a trial)</b><br>
      Reads the name of a machine from a photo of its label, on the phone itself. The photo is not kept.
    </td>
    <td valign="top">
      <img src="docs/images/import.webp" width="270" alt="Looking through an import: each exercise with what it becomes"><br>
      <b>Import from another app</b><br>
      Takes a FitNotes backup, or a CSV file of Strong or Hevy. You see what each exercise becomes before anything is saved, and can take it all back.
    </td>
  </tr>
</table>

**A widget for the home screen** shows the days since your last workout and has a Start button. The large size also shows the week as plates on
a bar, how many workouts of the weekly goal are done, and a button for a reminder in 1 hour. During a workout it says where you are and
since when, with Continue in place of Start.

**Everything is on the phone and works offline.** Each set is saved the moment it is logged. The app goes online only to look for a new
version of itself, and sends nothing about you or your workouts unless you set up the online backup. The location is read when you save where a gym is, and
after that only while the app is open, to choose the gym. Everything can be exported to a file and restored from it.

**An online backup, if you set it up.** Each change also goes to an online copy in your own free Cloudflare account, which keeps weekly copies.
A new phone gets everything from there. [How it works](docs/backup.md). It is tested with the real server code on a computer, but not yet on
Cloudflare.

## How a suggestion is chosen

This is for a day without a focus such as Push. The [design decisions](docs/design.md#rules-in-short) have more on the rules.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 380, "rankSpacing": 28, "nodeSpacing": 30}}}%%
flowchart TD
  A["What you did or added before, and this gym has or may have"] --> B["Score each muscle area: days rested against<br>its usual days, and how often you train it"]
  B --> C["Rested areas first: big muscles, then arms, then small ones"]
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

## Install

It needs Android 14 or later and a 64-bit ARM phone, which most are. Download `RepLog.apk` from the
[releases page](https://github.com/Siddigz/replog/releases) and open it. Android asks to allow installing from there. Updates come from the
same page: the app looks for one once a day on Wi-Fi, and installs it only after a tap.

## Later

A web version is planned, for the computer and for an iPhone, which cannot install this app. It is not started yet.

## Build and test

The tests need Node 26 or later. The app also needs Java 17 and the Android SDK.

```sh
npm install
npm test
npm run typecheck
npm run apk
```

[More on building](docs/building.md): the signing key, releases, licences, and rebuilding the exercise library and its pictures.

## Licence and credits

The code is under the [MIT License](LICENSE). What comes from others keeps its own licence:

- The drawings of the exercises, also in the pictures above, are from [Everkinetic](https://github.com/everkinetic/data), under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). They were recoloured, with the main muscle in red, and
  [keep that licence](assets/exercises/LICENSE.md).
- The exercises are from [free-exercise-db](https://github.com/yuhonas/free-exercise-db), which is in the public domain.
- The fonts are [Barlow](https://github.com/jpt/barlow), under the [SIL Open Font License](assets/fonts/OFL.txt).
- Labels are read with the models of [PP-OCRv6](https://github.com/PaddlePaddle/PaddleOCR) (Apache License 2.0) on
  [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT).
