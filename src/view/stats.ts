// All stats: what the charts show.
import { addDays, daysBetween, mondayOf, toLocal } from '../core/dates';
import { canHaveHelp } from '../core/help';
import { setupFor } from '../core/setup';
import type { ExerciseSetup } from '../core/setup';
import type { LocalDate, Measure, Unit } from '../core/types';
import { convert } from '../core/units';
import type { Machine } from '../data/machines';
import { usesMachines } from '../data/store';
import type { PastWorkout } from '../data/past';
import type { MachineName, Store } from '../data/store';
import { round, shown } from './amounts';
import { bodyWeights } from './bodyWeight';
import { monthLabels } from './charts';
import type { Measured } from './charts';
import { listGyms } from './gyms';
import { loadOf } from './help';
import { DAY_NAMES, mapOf } from './home';
import type { MapDay } from './home';
import type { Of } from './machines';
import { agoText, dateText, machineNamer } from './names';
import { formatNumber } from './numbers';
import { lengthOf } from './past';
import { settings } from './settings';

/** `detail` shows when the point or the bar is tapped. */
export type Detailed = Measured & { detail: string };
export interface Line {
  points: Detailed[];
  unit: string;
  /** The first and the last value as they are written, and their days. */
  first: string;
  now: string;
  from: string;
  to: string;
}
export interface StatBar { value: number; name: string; marked: boolean; detail: string }

/** An exercise, or one of its machines, that was done. */
export interface ExerciseChoice extends Of { title: string; detail: string }

export interface Stats {
  hasWorkouts: boolean;
  workoutsThisYear: number;
  /** Null without a workout whose times are known. */
  usualMinutes: number | null;
  /** Null when nothing was done yet. */
  progress: (Of & Line & { title: string }) | null;
  /** What progress can be shown of, done last first. */
  exercises: ExerciseChoice[];
  /** From Monday, and the last one is the current week. The value is the number of days trained, as for the goal. */
  weeks: StatBar[];
  goal: number;
  /** From Monday. */
  days: StatBar[];
  /** When workouts began, in blocks of 3 hours. Empty until enough times are known. */
  times: StatBar[];
  bodyWeight: Line & { dots: Measured[]; unit: Unit };
  /** The average visit, the longest first. */
  gyms: { name: string; value: number; text: string }[];
  map: MapDay[][];
}

const WEEKS = 12;
const SESSIONS = 12;
const RECENT_DAYS = 8 * 7;
// What is usual goes by the last year, so that it follows the owner and a break does not empty it.
const USUAL_DAYS = 365;
const HALF_LIFE = 7;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export async function readStats(
  store: Store, { exercise: chosen }: { exercise: Of | null }, now: number, timeZone: string,
): Promise<Stats> {
  const today = toLocal(now, timeZone).date;
  // Travelling west can leave a workout dated after today, which counts as today.
  const upToToday = <T extends { date: LocalDate }>(rows: T[]): T[] => rows.map((row) => (row.date > today ? { ...row, date: today } : row));
  const yearAgo = addDays(today, -USUAL_DAYS);
  const { get } = settings(store);
  const [allStarts, over, gyms, goal, unit, bodyUnit, weights] = await Promise.all([
    store.workoutStarts(), store.pastWorkouts({ from: yearAgo }), listGyms(store),
    get('weeklyGoal'), get('unit'), get('bodyUnit'), bodyWeights(store),
  ]);
  const starts = upToToday(allStarts);
  const trained = new Set(starts.map(({ date }) => date));
  const timed = over.flatMap((workout) => {
    const minutes = lengthOf(workout);
    return minutes === null ? [] : [{ gymId: workout.gym_id, minutes }];
  });

  const exercises = await readExercises(store, today);
  const isChosen = (one: Of) => one.exerciseId === chosen?.exerciseId && one.machineId === chosen.machineId;
  const shownOne = exercises.find(isChosen) ?? mostDone(exercises);

  return {
    hasWorkouts: starts.length > 0,
    workoutsThisYear: starts.filter(({ date }) => date.slice(0, 4) === today.slice(0, 4)).length,
    usualMinutes: middle(timed.map(({ minutes }) => minutes)),
    progress: shownOne ? await readProgress(store, shownOne, unit, today) : null,
    exercises: exercises.map(({ exerciseId, machineId, title, detail }) => ({ exerciseId, machineId, title, detail })),
    weeks: weekBars(trained, today), goal,
    days: dayBars([...trained].filter((date) => date > yearAgo)),
    times: timeBars(over.filter(({ date }) => date > yearAgo), timeZone),
    bodyWeight: weightLine(upToToday(weights), bodyUnit ?? unit, today),
    gyms: gyms.flatMap(({ id, name }) => {
      const visits = timed.filter(({ gymId }) => gymId === id).map(({ minutes }) => minutes);
      if (visits.length === 0) return [];
      const value = Math.round(visits.reduce((sum, minutes) => sum + minutes, 0) / visits.length);
      return [{ name, value, text: `${value} min` }];
    }).sort((a, b) => b.value - a.value),
    map: mapOf(trained, today),
  };
}

function middle(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) / 2;
  return Math.round((sorted[Math.floor(at)] + sorted[Math.ceil(at)]) / 2);
}

interface ExerciseDone extends ExerciseChoice { recent: number }

/** Each exercise that was done, or each of its machines, with in how many workouts lately. Done last first. */
async function readExercises(store: Store, today: LocalDate): Promise<ExerciseDone[]> {
  const [done, rows, machines] = await Promise.all([
    store.doneIn(), store.list<ExerciseSetup & { name: string }>('exercises'), store.machineNames(),
  ]);
  const known = new Map(rows.map((row) => [row.id, row]));
  const nameOf = machineNamer(machines);
  const found = new Map<string, Of & { name: string; last: LocalDate; workouts: Set<string> }>();
  for (const { exerciseId, machineId: own, date, workoutId } of done) {
    const exercise = known.get(exerciseId);
    if (!exercise) continue;
    const machine: MachineName | undefined = own === null || !usesMachines(exercise.kind) ? undefined : machines.get(own);
    // Sets without a machine, on an exercise that has become a machine since, have no history.
    if (usesMachines(exercise.kind) && (!machine || machine.deleted)) continue;
    const machineId = machine?.id ?? null;
    const key = JSON.stringify([exerciseId, machineId]);
    const one = found.get(key) ?? { exerciseId, machineId, name: exercise.name, last: date, workouts: new Set() };
    found.delete(key);
    // They come oldest first, so what was done last goes to the end.
    found.set(key, { ...one, last: date });
    if (daysBetween(date, today) < RECENT_DAYS) one.workouts.add(workoutId);
  }
  return [...found.values()].reverse().map(({ exerciseId, machineId, name, last, workouts }) => {
    const { title, type } = nameOf(name, machineId);
    const ago = agoText(Math.max(0, daysBetween(last, today)), '');
    return { exerciseId, machineId, title, detail: type ? `${type}, ${ago.toLowerCase()}` : ago, recent: workouts.size };
  });
}

/** Of those done as often, the one done last. */
const mostDone = (exercises: ExerciseDone[]): ExerciseDone | null =>
  exercises.reduce<ExerciseDone | null>((most, one) => (most && most.recent >= one.recent ? most : one), null);

interface Best extends Measured { reps: number }

/**
 * The heaviest set of each session with its reps, or the most reps or seconds where the last one had no weight. With help or
 * added weight, body weight is a step between them, so then any session that is shown decides.
 */
async function bestOfSessions(store: Store, { exerciseId, machineId }: Of, defaultUnit: Unit): Promise<{ values: Best[]; unit: string; none: string }> {
  const exercise = (await store.get<ExerciseSetup & { measure: Measure }>('exercises', exerciseId))!;
  const none = exercise.kind === 'bodyweight' ? 'no added weight' : 'no weight';
  if (exercise.measure === 'time') {
    const held = (await store.holds({ exerciseId, machineId })).map(({ date, seconds }) => ({ date, value: Math.max(...seconds), reps: 0 }));
    return { values: held.filter(({ value }) => value > 0), unit: 's', none };
  }
  const { unit } = setupFor(exercise, machineId === null ? null : await store.get<Machine>('machines', machineId), defaultUnit);
  const sessions = (await store.history({ exerciseId, machineId }, unit))
    .map(({ date, sets }) => ({ date, sets: sets.filter(({ reps }) => reps > 0) })).filter(({ sets }) => sets.length > 0);
  // With fewer days, all of them.
  const from = [...new Set(sessions.map(({ date }) => date))].slice(-SESSIONS)[0];
  const hasWeight = canHaveHelp(exerciseId)
    ? sessions.some(({ date, sets }) => date >= from && sets.some(({ weight }) => weight !== 0))
    : sessions.at(-1)?.sets.some(({ weight }) => weight > 0);
  return {
    values: sessions.map(({ date, sets }) => sets
      .map((set) => ({ date, value: hasWeight ? round(shown(set), 2) : set.reps, reps: set.reps })).reduce(better)),
    unit: hasWeight ? unit : 'reps', none,
  };
}

const better = (a: Best, b: Best): Best => (b.value > a.value || (b.value === a.value && b.reps > a.reps) ? b : a);

async function readProgress(store: Store, of: ExerciseChoice, defaultUnit: Unit, today: LocalDate): Promise<Stats['progress']> {
  const { exerciseId, machineId, title } = of;
  const { values, unit, none } = await bestOfSessions(store, of, defaultUnit);
  // Two workouts in a day are one point, or a tap could not tell them apart.
  const byDay = new Map<LocalDate, Best>();
  for (const one of values) {
    const date = one.date > today ? today : one.date;
    const other = byDay.get(date);
    byDay.set(date, { ...(other ? better(other, one) : one), date });
  }
  const best = [...byDay.values()].slice(-SESSIONS);
  // Null for reps, seconds and any other exercise.
  const load = (value: number): string | null => (unit === 'lb' || unit === 'kg' ? loadOf(exerciseId, value, unit) : null);
  const points = best.map(({ date, value, reps }) => ({
    date, value, detail: `${load(value) ?? (value > 0 ? withUnit(value, unit) : `${withUnit(reps, 'reps')}, ${none}`)}, ${inText(date, today)}`,
  }));
  return { exerciseId, machineId, title, unit, points, ...ends(points, unit, today, load) };
}

const withUnit = (value: number, unit: string): string => `${formatNumber(value)} ${unit === 'reps' && value === 1 ? 'rep' : unit}`;

const dayName = (date: LocalDate, today: LocalDate): string => (date === today ? 'Today' : dateText(date, today));

/** The same after a comma. */
const inText = (date: LocalDate, today: LocalDate): string => (date === today ? 'today' : dateText(date, today));

/** `load` gives the words for a value, if it has any. */
function ends(
  measured: Measured[], unit: string, today: LocalDate, load: (value: number) => string | null = () => null,
): Omit<Line, 'points' | 'unit'> {
  if (measured.length === 0) return { first: '', now: '', from: '', to: '' };
  const [first, last] = [measured[0], measured.at(-1)!];
  return {
    first: load(first.value) ?? (first.value > 0 ? formatNumber(first.value) : 'no weight'), now: load(last.value) ?? withUnit(last.value, unit),
    from: dayName(first.date, today), to: dayName(last.date, today),
  };
}

function weekBars(trained: Set<LocalDate>, today: LocalDate): StatBar[] {
  const thisWeek = mondayOf(today);
  const mondays = Array.from({ length: WEEKS }, (_, i) => addDays(thisWeek, (i - WEEKS + 1) * 7));
  const values = mondays.map((monday) => DAY_NAMES.filter((_, i) => trained.has(addDays(monday, i))).length);
  const names = monthLabels(mondays);
  const highest = values.lastIndexOf(Math.max(...values));
  return mondays.map((monday, i) => ({
    value: values[i], name: names[i], marked: values[i] > 0 && (i === highest || i === WEEKS - 1),
    // Within 12 weeks the year is known.
    detail: `${values[i]} ${values[i] === 1 ? 'day' : 'days'}, ${monday === thisWeek ? 'this week' : `week of ${dateText(monday, monday)}`}`,
  }));
}

function dayBars(dates: LocalDate[]): StatBar[] {
  const values = WEEKDAYS.map((_, i) => dates.filter((date) => daysBetween(mondayOf(date), date) === i).length);
  const highest = values.indexOf(Math.max(...values));
  return values.map((value, i) => ({
    value, name: DAY_NAMES[i], marked: value > 0 && i === highest,
    detail: `${value === 0 ? 'No' : value} ${WEEKDAYS[i]}${value === 1 ? '' : 's'}`,
  }));
}

const BLOCK = 3;
/** The first block that always shows. The night only does when there was a workout in it. */
const MORNING = 6 / BLOCK;
/** With fewer, a chart would call one workout usual. */
const TIMES_NEEDED = 5;
const HOURS = ['midnight', '3 am', '6 am', '9 am', 'noon', '3 pm', '6 pm', '9 pm', 'midnight'];

/** From the arrival at the gym, or else from Start. Only of workouts whose time is known. */
function timeBars(workouts: PastWorkout[], timeZone: string): StatBar[] {
  const known = workouts.filter(({ imported, date, started_at: start }) =>
    // On another day than here, it was in another time zone, and nothing says what the time was there.
    !imported && toLocal(start, timeZone).date === date);
  if (known.length < TIMES_NEEDED) return [];
  const values = Array<number>(24 / BLOCK).fill(0);
  for (const { since } of known) values[Math.floor(toLocal(since, timeZone).minute / (BLOCK * 60))]++;
  const highest = values.indexOf(Math.max(...values));
  return values.map((value, i) => ({
    value, name: i === 0 ? '12 am' : HOURS[i], marked: i === highest,
    detail: `${value === 0 ? 'No' : value} ${value === 1 ? 'workout' : 'workouts'}, ${blockText(HOURS[i], HOURS[i + 1])}`,
  })).slice(Math.min(MORNING, values.findIndex((value) => value > 0)));
}

/** Such as "6 to 9 pm" or "9 am to noon". */
const blockText = (from: string, to: string): string =>
  `${from.slice(-3) === to.slice(-3) ? from.slice(0, -3) : from} to ${to}`;

/** An exponential average in which what was weighed 7 days ago counts half as much. Given and returned oldest first. */
export function smoothed(measured: Measured[]): Measured[] {
  const line: Measured[] = [];
  for (const { date, value } of measured) {
    const last = line.at(-1);
    const kept = last ? 0.5 ** (daysBetween(last.date, date) / HALF_LIFE) : 0;
    line.push({ date, value: last ? last.value * kept + value * (1 - kept) : value });
  }
  return line;
}

/** The 12 weeks up to the last time, or the last two times when they are further apart, smoothed from all of what was weighed. */
function weightLine(weights: { date: LocalDate; value: number; unit: Unit }[], unit: Unit, today: LocalDate): Stats['bodyWeight'] {
  // The last one of each day counts.
  const byDay = new Map(weights.map(({ date, value, unit: own }) => [date, convert(value, own, unit)]));
  const all = [...byDay].map(([date, value]) => ({ date, value }));
  const since = all.length > 0 ? addDays(all.at(-1)!.date, -WEEKS * 7) : today;
  const count = Math.max(2, all.filter(({ date }) => date >= since).length);
  const recent = <T extends Measured>(list: T[]) => list.slice(-count).map((one) => ({ ...one, value: round(one.value, 1) }));
  const dots = recent(all);
  const points = recent(smoothed(all))
    .map((point, i) => ({ ...point, detail: `${withUnit(dots[i].value, unit)}, ${inText(point.date, today)}` }));
  return { points, dots, unit, ...ends(dots, unit, today) };
}
