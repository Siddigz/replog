# RepLog

A personal gym app for logging workouts. It is in development: there are no screens yet.

## Tests

The tests and scripts need Node 26 or later.

```sh
npm install
npm test
npm run typecheck
```

## Exercise library

The bundled exercises come from [free-exercise-db](https://github.com/yuhonas/free-exercise-db),
which is in the public domain. `src/library/picks.json` lists the ones included, most common first,
with any clearer names. An exercise that the source lacks is written there in full.

To rebuild `src/library/exercises.json` after changing the picks, download the source's
`dist/exercises.json` and run:

```sh
node scripts/build-library.ts path/to/exercises.json
```

## FitNotes import

To see what a FitNotes backup would import and how its exercise names match the library, without
saving anything:

```sh
node scripts/try-fitnotes.ts path/to/backup.fitnotes
```
