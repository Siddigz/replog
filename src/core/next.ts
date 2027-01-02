import parts from '../library/parts.json';
import { daysBetween } from './dates';
import { byName } from './names';
import type { LocalDate, Muscle } from './types';
import { weekOf } from './week';
import type { SetsDone } from './week';

export interface Candidate { id: string; name: string; primary: Muscle[]; secondary: Muscle[]; common: number } // lower = more common
export interface DoneExercise { exerciseId: string; date: LocalDate }

/** The muscles are taken in these areas, which rest and are ranked as one. A leg or a pull day takes legs and back by muscle. */
export type Area = 'chest' | 'back' | 'legs' | 'shoulders' | 'lats' | 'middle back' | 'quadriceps' | 'hamstrings' | 'glutes' | 'biceps' | 'triceps' | 'abdominals' | 'calves' | 'forearms'
  | 'lower back' | 'traps' | 'abductors' | 'adductors' | 'neck';
/** Finer than a muscle. Only for choosing an exercise, as the owner finds such names too specific. */
export type Part = keyof typeof parts;
export type Focus = 'push' | 'pull' | 'legs' | 'upper' | 'arms' | 'core' | 'full';

export interface NextPick {
  exerciseId: string;
  /** Why it was picked: the area, or the muscle or part of it that rested longer than the area. */
  target: Target;
  /** Since the target was mainly trained, null if never. */
  daysAgo: number | null;
  /** For something that nothing they do trains. */
  isNew: boolean;
  /** Its area had little this week, and comes earlier for it. */
  isLittle?: true;
}

export interface NextInput {
  /** Every exercise, to tell what the history trained. */
  all: Candidate[];
  /** What this place has. */
  available: Candidate[];
  /** What they did at another gym, or without saying where, that this place is not known to have. */
  unsure: Candidate[];
  /** The ids of those the owner made, or put on the list of this place by hand. */
  added: ReadonlySet<string>;
  /** What a New one can be, also when this place is not known to have it. Without any there is no New one. */
  fresh: Candidate[];
  /** Before this workout. */
  done: DoneExercise[];
  /** How many sets were done in the last weeks, with those of this workout as of today. Without them the week has no say. */
  sets?: SetsDone[];
  /** The ids of those kept to another kind of place. They rest a muscle, but do not count as something they do here. */
  away: ReadonlySet<string>;
  /** For what an import brought: the days of the workouts logged before that, which cannot have passed it over. */
  notYet?: ReadonlyMap<string, ReadonlySet<LocalDate>>;
  /** The ids of the exercises of this workout. They count as today, also after midnight. */
  current: string[];
  /** How many workouts there were before this one. What is missing takes turns by it. */
  workouts: number;
  /** The day this workout began. The New one goes by it, so that it stays the same after midnight. */
  started: LocalDate;
  today: LocalDate;
  /** What the workout is for, if chosen. */
  focus?: Focus | null;
  /** How many to give after the usual ones, for when those are swiped away. */
  more?: number;
}

interface AreaRule {
  muscles: readonly Muscle[];
  /** The usual days between two workouts of it. After that it is due. */
  gap: number;
  /** Lower ones are shown first: big ones, arms, small ones. */
  row: number;
}

/** Listed in the order that settles ties. */
export const AREAS: Record<Area, AreaRule> = {
  chest: { muscles: ['chest'], gap: 4, row: 0 },
  back: { muscles: ['lats', 'middle back'], gap: 4, row: 0 },
  lats: { muscles: ['lats'], gap: 4, row: 0 },
  'middle back': { muscles: ['middle back'], gap: 4, row: 0 },
  legs: { muscles: ['quadriceps', 'hamstrings', 'glutes'], gap: 5, row: 0 },
  quadriceps: { muscles: ['quadriceps'], gap: 5, row: 0 },
  hamstrings: { muscles: ['hamstrings'], gap: 5, row: 0 },
  glutes: { muscles: ['glutes'], gap: 5, row: 0 },
  shoulders: { muscles: ['shoulders'], gap: 5, row: 0 },
  biceps: { muscles: ['biceps'], gap: 6, row: 1 },
  triceps: { muscles: ['triceps'], gap: 6, row: 1 },
  abdominals: { muscles: ['abdominals'], gap: 8, row: 2 },
  calves: { muscles: ['calves'], gap: 8, row: 2 },
  forearms: { muscles: ['forearms'], gap: 8, row: 2 },
  'lower back': { muscles: ['lower back'], gap: 10, row: 2 },
  traps: { muscles: ['traps'], gap: 10, row: 2 },
  abductors: { muscles: ['abductors'], gap: 10, row: 2 },
  adductors: { muscles: ['adductors'], gap: 10, row: 2 },
  neck: { muscles: ['neck'], gap: 10, row: 2 },
};
const BIG_ROW = 0;
const ARM_ROW = 1;
const SMALL_ROW = 2;
const ALL_AREAS = Object.keys(AREAS) as Area[];
/** Every muscle once, with legs and back as one. */
const WHOLE_AREAS = ALL_AREAS.filter((area) => !ALL_AREAS.some((other) => other !== area && AREAS[other].muscles.includes(AREAS[area].muscles[0])
  && AREAS[other].muscles.length > AREAS[area].muscles.length));

/** Those everybody should train, so one that nothing trains is missing. */
const MAIN_AREAS: readonly Area[] = ['chest', 'back', 'legs', 'shoulders', 'biceps', 'triceps', 'abdominals', 'calves'];

/** The first part is that of an exercise without one, and goes by the name of the area. */
const PARTS: Partial<Record<Area, readonly Part[]>> = {
  chest: ['middle chest', 'upper chest', 'lower chest'],
  shoulders: ['front shoulders', 'side shoulders', 'rear shoulders'],
};
/** The parts that can be missing while their area is trained. */
const MAIN_PARTS: readonly { area: Area; part: Part }[] = [
  { area: 'chest', part: 'upper chest' }, { area: 'shoulders', part: 'side shoulders' }, { area: 'shoulders', part: 'rear shoulders' },
];
const PART_OF = new Map((Object.keys(parts) as Part[]).flatMap((part) => parts[part].map((id) => [id, part] as const)));

export const FOCUS_AREAS: Record<Focus, readonly Area[]> = {
  push: ['chest', 'shoulders', 'triceps'],
  pull: ['lats', 'middle back', 'biceps', 'traps', 'forearms'],
  legs: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'abductors', 'adductors'],
  upper: ['chest', 'shoulders', 'triceps', 'lats', 'middle back', 'biceps', 'traps', 'forearms'],
  arms: ['biceps', 'triceps', 'forearms'],
  core: ['abdominals', 'lower back'],
  full: MAIN_AREAS,
};

export const MAX_PICKS = 3;
const EARLY_WORKOUTS = 6;                 // before this many earlier ones, a muscle group never trained can come first
const MAX_REST_DAYS = 14;                 // longer rest does not raise the score, and an area that rested this long was left out
const LITTLE_DAYS = 1;                    // trained a little today or yesterday...
const LITTLE_COST = 0.5;                  // ...takes this off the score
const PLENTY_DAYS = 6;                    // for so long an area that had plenty this week lets others go first
const SHARE_WORKOUTS = 20;                // how often an area is trained goes by the last ones
const LEAST_SHARE = 0.3;                  // what an area not in any of them still counts for
const LEAST_TIMES = 2;                    // done less often it was only tried: a small area in those workouts, a muscle or part on any day
const RECENT_DAYS = 60;                   // exercises done since then take turns, and a muscle done since then was not only tried
const SMALL_AFTER = 2;                    // a small area waits for this many exercises of the workout...
const FIRST_AFTER = 4;                    // ...and after this many, the arm or small area furthest past its gap comes first
const HELD_DAYS = 21;                     // a big area further past its gap is one they leave out, so it does not hold that back
const BIG_TIMES = 2;                      // on a day for some muscles, this many exercises for each big one come before the rest
const SKIPS = 3;                          // passed over in this many workouts, an exercise steps back behind the others of its area
/** The days for what is small elsewhere, where it does not wait. */
const SMALL_DAYS: readonly Focus[] = ['arms', 'core'];

/** A muscle and an area with the same name are the same. */
export type Target = Muscle | Area | Part;

const works = (exercise: Candidate, area: Area): boolean => AREAS[area].muscles.some((muscle) => exercise.primary.includes(muscle));

/** Null for an area without parts. */
function partOf(exercise: Candidate, area: Area): Part | null {
  const own = PARTS[area];
  if (!own) return null;
  const part = PART_OF.get(exercise.id);
  return part && own.includes(part) ? part : own[0];
}

/** Everything an exercise mainly trains. */
function targetsOf(exercise: Candidate): Set<Target> {
  const areas = ALL_AREAS.filter((area) => works(exercise, area));
  return new Set([...exercise.primary, ...areas, ...areas.flatMap((area) => partOf(exercise, area) ?? [])]);
}

/** The last day it was done, and on how many. Days are counted from a fixed one. */
interface Past { last: number; days: number }
type Pasts<K> = Map<K, Past>;
/** What was done up to some moment. */
interface History { exercises: Pasts<string>; targets: Pasts<Target> }
/** The exercises of one day. */
interface Workout { day: number; ids: Set<string> }

const dayOf = (date: LocalDate): number => daysBetween('2000-01-01', date);
const daysSince = <K>(pasts: Pasts<K>, key: K, day: number): number | undefined => {
  const past = pasts.get(key);
  return past && day - past.last;
};

/** Oldest first. Travelling west can leave a workout dated after today, which counts as today. */
function workoutsOf(done: DoneExercise[], today: LocalDate): Workout[] {
  const byDate = new Map<LocalDate, Set<string>>();
  for (const { exerciseId, date } of done) {
    const day = date > today ? today : date;
    const ids = byDate.get(day);
    if (ids) ids.add(exerciseId);
    else byDate.set(day, new Set([exerciseId]));
  }
  return [...byDate].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, ids]) => ({ day: dayOf(date), ids }));
}

type TargetsById = Map<string, Set<Target>>;
const targetsById = (all: Candidate[]): TargetsById => new Map(all.map((exercise) => [exercise.id, targetsOf(exercise)]));

function addTo(history: History, { day, ids }: Workout, targets: TargetsById): void {
  const add = <K>(pasts: Pasts<K>, key: K) => pasts.set(key, { last: day, days: (pasts.get(key)?.days ?? 0) + 1 });
  const trained = new Set<Target>();
  for (const id of ids) {
    add(history.exercises, id);
    for (const target of targets.get(id) ?? []) trained.add(target);
  }
  for (const target of trained) add(history.targets, target);
}

function historyOf(workouts: Workout[], targets: TargetsById): History {
  const history: History = { exercises: new Map(), targets: new Map() };
  for (const workout of workouts) addTo(history, workout, targets);
  return history;
}

/** The days since each muscle, area and part was mainly trained. One that never was is not in it. */
export function lastTrained(all: Candidate[], done: DoneExercise[], today: LocalDate): Map<Target, number> {
  const { targets } = historyOf(workoutsOf(done, today), targetsById(all));
  return new Map([...targets].map(([target, { last }]) => [target, dayOf(today) - last]));
}

/** The one of `WHOLE_AREAS` that it is in. */
const wholeOf = (area: Area): Area => WHOLE_AREAS.find((one) => AREAS[one].muscles.includes(AREAS[area].muscles[0]))!;

interface Need {
  score: number;
  isDue: boolean;
  overdue: number;
  /** Trained a little today or yesterday. */
  isTouched: boolean;
}

/** How much an area needs an exercise. */
function needOf(area: Area, all: Candidate[], workouts: Workout[], history: History, targets: TargetsById, day: number): Need {
  const { muscles, gap } = AREAS[area];
  const whole = wholeOf(area);
  const lately = workouts.slice(-SHARE_WORKOUTS);
  const times = lately.filter(({ ids }) => [...ids].some((id) => targets.get(id)?.has(area))).length;
  const isTouched = all.some((exercise) => (daysSince(history.exercises, exercise.id, day) ?? Infinity) <= LITTLE_DAYS
    && !works(exercise, whole) && muscles.some((muscle) => exercise.secondary.includes(muscle)));
  const days = daysSince(history.targets, area, day) ?? MAX_REST_DAYS;
  return {
    overdue: days - gap, isTouched,
    isDue: days >= gap && times >= (MAIN_AREAS.includes(whole) ? 1 : LEAST_TIMES),
    score: (Math.min(days, MAX_REST_DAYS) / gap - (isTouched ? LITTLE_COST : 0)) * (LEAST_SHARE + times / Math.max(1, lately.length)),
  };
}

const byCommon = (a: Candidate, b: Candidate): number => a.common - b.common || byName(a.name, b.name);

/** Not one only tried long ago. */
const isTheirs = (target: Target, { targets }: History, day: number): boolean =>
  (targets.get(target)?.days ?? 0) >= LEAST_TIMES || (daysSince(targets, target, day) ?? Infinity) <= RECENT_DAYS;

/** The first of those that rested longest. One never trained rested longest of all. One only tried long ago is left out, if it can be. */
function longestRested<T extends Target>(targets: readonly T[], history: History, day: number, picked: Set<Target>): T {
  const isOne = (target: T): boolean => isTheirs(target, history, day);
  const rested = (target: T): number => (picked.has(target) ? -1 : daysSince(history.targets, target, day) ?? Infinity);
  // A part that should not be missing is always one of them.
  const theirs = targets.some(isOne) ? targets.filter((target) => isOne(target) || MAIN_PARTS.some(({ part }) => part === target)) : targets;
  return theirs.reduce((best, one) => (rested(one) > rested(best) ? one : best));
}

interface Choosing {
  history: History;
  day: number;
  /** How often each was passed over. */
  skips: Map<string, number>;
  isUnsure: ReadonlySet<string>;
  /** What is trained by the ones chosen already. */
  picked: Set<Target>;
}

/** The exercise for an area out of its options, and the muscle or part it is for. */
function choose(area: Area, options: Candidate[], { history, day, skips, isUnsure, picked }: Choosing): { best: Candidate; target: Target } {
  const stepsBack = ({ id }: Candidate): number => Math.floor((skips.get(id) ?? 0) / SKIPS);
  const least = Math.min(...options.map(stepsBack));
  options = options.filter((exercise) => stepsBack(exercise) === least);

  const muscle = longestRested(AREAS[area].muscles.filter((one) => options.some(({ primary }) => primary.includes(one))), history, day, picked);
  options = options.filter(({ primary }) => primary.includes(muscle));
  const own = PARTS[area]?.filter((part) => options.some((exercise) => partOf(exercise, area) === part));
  const part = own ? longestRested(own, history, day, picked) : null;

  const days = ({ id }: Candidate): number => history.exercises.get(id)?.days ?? 0;
  const daysAgo = ({ id }: Candidate): number => daysSince(history.exercises, id, day) ?? Infinity;
  const isRecent = (exercise: Candidate): boolean => daysAgo(exercise) <= RECENT_DAYS;
  const [best] = options.filter((exercise) => partOf(exercise, area) === part).sort((a, b) =>
    Number(isRecent(b)) - Number(isRecent(a)) || Number(isUnsure.has(a.id)) - Number(isUnsure.has(b.id))
    || (isRecent(a) ? daysAgo(b) - daysAgo(a) : 0) || days(b) - days(a) || byCommon(a, b));
  return { best, target: part ?? muscle };
}

/**
 * How often each option was passed over since it was last done, once it had rested for the gap of its area: in a workout that did
 * something else for the area, or left it out though it had rested as long as counts. A split with one day a week for an area passes
 * nothing over. What was on screen is not known, so it goes by what these rules would have chosen. The sets of a week have no part in
 * that: they only move whole areas, and this is about the exercises within one.
 */
function skipsOf(options: Candidate[], added: ReadonlySet<string>, workouts: Workout[], targets: TargetsById, isUnsure: ReadonlySet<string>,
  notYet: NextInput['notYet']): Map<string, number> {
  const daysWithout = new Map([...notYet ?? []].map(([id, dates]) => [id, new Set([...dates].map(dayOf))]));
  // It starts at a workout that stays the same for a while, or the count would never move on for one who always passes.
  const from = Math.max(0, Math.floor(workouts.length / SHARE_WORKOUTS) - 1) * SHARE_WORKOUTS;
  const history = historyOf(workouts.slice(0, from), targets);
  const skips = new Map<string, number>();
  const optionsOf = new Map(WHOLE_AREAS.map((area) => [area, options.filter((exercise) => works(exercise, area))]));
  for (const workout of workouts.slice(from)) {
    const { day, ids } = workout;
    const passed = new Set<string>();
    for (const [area, all] of optionsOf) {
      const isTrained = [...ids].some((id) => targets.get(id)?.has(area));
      if (!isTrained && (daysSince(history.targets, area, day) ?? Infinity) < MAX_REST_DAYS) continue;
      const own = all.filter(({ id }) => (history.exercises.has(id) || added.has(id)) && !daysWithout.get(id)?.has(day));
      if (own.length === 0) continue;
      const { best } = choose(area, own, { history, day, skips, isUnsure, picked: new Set() });
      if (!ids.has(best.id) && (daysSince(history.exercises, best.id, day) ?? Infinity) >= AREAS[area].gap) passed.add(best.id);
    }
    for (const id of passed) skips.set(id, (skips.get(id) ?? 0) + 1);
    for (const id of ids) skips.delete(id);
    addTo(history, workout, targets);
  }
  return skips;
}

/** The main areas that none of the exercises mainly trains, and then the parts. */
function missingFrom(exercises: Candidate[]): { area: Area; target: Area | Part }[] {
  const has = new Set(exercises.flatMap((exercise) => [...targetsOf(exercise)]));
  return [
    ...MAIN_AREAS.filter((area) => !has.has(area)).map((area) => ({ area, target: area })),
    ...MAIN_PARTS.filter(({ area, part }) => has.has(area) && !has.has(part)).map(({ area, part }) => ({ area, target: part })),
  ];
}

/** Sorts by the first number that differs. */
const byNumbers = <T>(numbersOf: (one: T) => number[]) => (a: T, b: T): number => {
  const [first, second] = [numbersOf(a), numbersOf(b)];
  return first.map((number, i) => number - second[i]).find((difference) => difference !== 0) ?? 0;
};

/**
 * Up to three exercises to do next. For any day the areas that rested come first, then those trained yesterday, then today, and
 * within that big ones, arms and small ones. On a day for some muscles its big ones come first, then arms and small ones. Small
 * ones wait until the end of the workout, one at a time. An area that had plenty of sets this week, against what is usual, comes
 * after the others that are due, and one that is due and had little comes before the others of its size. In an area the muscle, and
 * then the part, that rested longest comes first, and its exercises take turns. Only what the owner does or added is offered, except
 * that the last one is New while a main area or part is missing, which is one that nothing they do trains. In the first few workouts,
 * for any day, it goes before what was trained yesterday or today when it is for a muscle group never trained. On a first day it is
 * the most common exercises instead.
 * With `more` the next ones of what they do follow, in the order they would be chosen, and never a second New one.
 */
export function suggestNext(input: NextInput): NextPick[] {
  const { all, available, unsure, added, fresh, done, away, current, workouts: count, started, today, focus, notYet, sets = [], more = 0 } = input;
  const areas = focus ? ALL_AREAS.filter((area) => FOCUS_AREAS[focus].includes(area)) : WHOLE_AREAS;
  const targets = targetsById(all);
  const before = new Set(done.map(({ exerciseId }) => exerciseId).filter((id) => !away.has(id)));
  const isFirst = !all.some(({ id, primary }) => primary.length > 0 && before.has(id));

  const day = dayOf(today);
  const earlier = workoutsOf(done, today);
  const isAgain = earlier.at(-1)?.day === day;
  const todays = new Set([...(isAgain ? earlier.at(-1)!.ids : []), ...current]);
  const workouts = [...(isAgain ? earlier.slice(0, -1) : earlier), ...(todays.size > 0 ? [{ day, ids: todays }] : [])];
  const history = historyOf(workouts, targets);
  const needs = new Map(areas.map((area) => [area, needOf(area, all, workouts, history, targets, day)]));
  const need = (area: Area): Need => needs.get(area)!;
  const since = (target: Target): number | null => daysSince(history.targets, target, day) ?? null;
  const isToday = ({ id }: Candidate): boolean => daysSince(history.exercises, id, day) === 0;
  /** 0 when it rested, 1 when it was trained yesterday and 2 when today. */
  const restPlace = (area: Area): number => 2 - Math.min(since(area) ?? 2, 2);

  const week = weekOf(new Map(areas.map((area) => [area, AREAS[area].muscles])), all, sets, today);
  /** Not when it rested for most of a week. One who trains it once a week with many sets may come a day early. */
  const hadPlenty = (area: Area): boolean => week.get(area) === 'plenty' && (since(area) ?? 0) < PLENTY_DAYS;
  /** Due ones first, then those that had plenty this week, and then the ones that are not due yet, for which the week has no say. */
  const duePlace = (area: Area): number => (!need(area).isDue ? 2 : hadPlenty(area) ? 1 : 0);
  /** Never for what was trained today or yesterday, also if only a little. */
  const hadLittle = (area: Area): boolean => week.get(area) === 'little' && need(area).isDue && (since(area) ?? 0) > LITTLE_DAYS && !need(area).isTouched;
  /** Without anything out of the usual the areas are shown by score alone. */
  const isOdd = areas.some((area) => duePlace(area) === 1 || hadLittle(area));

  /** With more history, one who leaves a muscle group out means to. */
  const isEarly = !focus && count < EARLY_WORKOUTS;
  const newPick = isFirst ? null : pickNew();
  const most = MAX_PICKS - (newPick ? 1 : 0);
  const picks = pickKnown(most, more);
  if (newPick) {
    // At first a muscle group never trained goes before those trained yesterday or today. Anything else new is the last.
    const usual = picks.slice(0, most);
    const place = !isEarly || !areas.some((area) => isUntrained(area, history) && targets.get(newPick.exerciseId)!.has(area)) ? -1 : usual.findIndex(isLately);
    picks.splice(place < 0 ? usual.length : place, 0, newPick);
  }
  if (picks.some(({ isLittle }) => isLittle)) {
    // Only said of one that is further up than it would be otherwise.
    const without = suggestNext({ ...input, sets: [] }).map(({ exerciseId }) => exerciseId);
    picks.forEach((pick, i) => {
      const place = without.indexOf(pick.exerciseId);
      if (place >= 0 && place <= i) delete pick.isLittle;
    });
  }
  return picks.length > 0 ? picks : pickAny();

  /** For a big muscle or an arm that nothing they ever did trains. */
  function isUntrained(area: Area, past: History): boolean {
    return MAIN_AREAS.includes(area) && AREAS[area].row !== SMALL_ROW && !past.targets.has(area);
  }

  /** Whether it is for something trained yesterday or today. */
  function isLately({ exerciseId }: NextPick): boolean {
    return areas.some((area) => targets.get(exerciseId)!.has(area) && restPlace(area) > 0);
  }

  /** It goes by the time before this workout, so that it stays the same in it. */
  function pickNew(): NextPick | null {
    if (fresh.length === 0) return null;
    const were = missingFrom(all.filter(({ id }) => before.has(id)));
    const hadNew = current.some((id) => were.some(({ target }) => targets.get(id)?.has(target)));

    const missing = missingFrom(all.filter(({ id }) => before.has(id) || added.has(id)));
    const muscles = new Set(areas.flatMap((area) => AREAS[area].muscles));
    const options = missing.filter(({ area }) => AREAS[area].muscles.some((muscle) => muscles.has(muscle))).flatMap(({ area, target }) => {
      const best = mostCommon(target);
      return best ? [{ area, pick: { exerciseId: best.id, target, daysAgo: null, isNew: true } }] : [];
    });
    if (hadNew) {
      // One a workout is enough, unless at first a muscle group was never trained and what would show was trained yesterday or today.
      const untrained = isEarly ? options.find(({ area }) => isUntrained(area, history)) : undefined;
      return untrained && pickKnown(MAX_PICKS).some(isLately) ? untrained.pick : null;
    }
    if (options.length === 0) return null;
    const then = started === today && current.length === 0 ? history : historyOf(workoutsOf(done, started), targets);
    const upper = options.find(({ pick }) => pick.target === 'upper chest');
    if (upper && needOf('chest', all, workoutsOf(done, started), then, targets, dayOf(started)).isDue) return upper.pick;
    const rested = options.filter(({ area }) => (daysSince(then.targets, area, dayOf(started)) ?? Infinity) > LITTLE_DAYS);
    // At first, with something trained the day before, a muscle group never trained comes before a small one or a part.
    const untrained = isEarly && areas.some((area) => (daysSince(then.targets, area, dayOf(started)) ?? Infinity) <= LITTLE_DAYS)
      ? options.filter(({ area }) => isUntrained(area, then)) : [];
    const turns = [untrained, rested, options].find((some) => some.length > 0)!;
    return turns[count % turns.length].pick;
  }

  /** Of the library. What this place has goes first between equally common ones. */
  function mostCommon(target: Target): Candidate | undefined {
    const isHere = new Set(available.map(({ id }) => id));
    return fresh.filter((exercise) => targets.get(exercise.id)!.has(target) && !isToday(exercise))
      .sort((a, b) => a.common - b.common || Number(isHere.has(b.id)) - Number(isHere.has(a.id)) || byName(a.name, b.name))[0];
  }

  /** One of the library, when nothing they do is left for this day. */
  function pickAny(): NextPick[] {
    const ranked = [...areas].sort(byNumbers((area) => [restPlace(area), AREAS[area].row, -need(area).score]));
    for (const area of ranked) {
      const best = mostCommon(area);
      if (best) return [{ exerciseId: best.id, target: area, daysAgo: since(area), isNew: !before.has(best.id) }];
    }
    return [];
  }

  /** Those after `most` keep the order they were taken in. */
  function pickKnown(most: number, after = 0): NextPick[] {
    const isUnsure = new Set(unsure.map(({ id }) => id));
    const theirs = [...available, ...unsure].filter(({ id }) => isFirst || before.has(id) || added.has(id));
    const skips = skipsOf(theirs, added, earlier, targets, isUnsure, notYet);
    const left = new Set(theirs.filter((exercise) => !isToday(exercise)));
    const optionsFor = (area: Area): Candidate[] => [...left].filter((exercise) => works(exercise, area));
    const hasOptions = (area: Area): boolean => {
      for (const exercise of left) if (works(exercise, area)) return true;
      return false;
    };

    const picked = new Set<Target>();
    const times = new Map(areas.map((area) => [area, 0]));
    const found: { pick: NextPick; shown: number[] }[] = [];
    const take = (area: Area, shown: number[]): void => {
      const { best, target } = choose(area, optionsFor(area), { history, day, skips, isUnsure, picked });
      left.delete(best);
      for (const one of targets.get(best.id)!) picked.add(one);
      for (const one of areas) if (works(best, one)) times.set(one, times.get(one)! + 1);
      const named = since(target) === since(area) ? area : target;
      found.push({ shown, pick: { exerciseId: best.id, target: named, daysAgo: since(named), isNew: false, ...(hadLittle(area) && { isLittle: true }) } });
    };

    const rowOf = (area: Area): number => AREAS[area].row;
    const hasWaiting = !focus || !SMALL_DAYS.includes(focus);
    const isForMuscles = hasWaiting && Boolean(focus);
    const timesToday = new Map(areas.map((area) => [area, [...todays].filter((id) => targets.get(id)?.has(area)).length]));

    if (hasWaiting && current.length >= FIRST_AFTER) {
      const open = areas.filter((area) => optionsFor(area).length > 0 && duePlace(area) === 0);
      const isHeld = open.some((area) => rowOf(area) === BIG_ROW && need(area).overdue <= HELD_DAYS);
      const hadSmall = areas.some((area) => rowOf(area) === SMALL_ROW && timesToday.get(area)! > 0);
      // On a day for some muscles its arms come before its small ones. Not for Full body, where calves and abs would never have their turn.
      const isArmLeft = isForMuscles && focus !== 'full' && areas.some((area) => rowOf(area) === ARM_ROW && optionsFor(area).length > 0 && timesToday.get(area) === 0);
      const [first] = open.filter((area) => rowOf(area) === ARM_ROW || (rowOf(area) === SMALL_ROW && !hadSmall && !isArmLeft))
        .sort(byNumbers((area) => [-need(area).overdue, rowOf(area)]));
      if (first && !isHeld) take(first, [-1]);
    }

    const isWaiting = (area: Area): boolean => hasWaiting && rowOf(area) === SMALL_ROW
      && (current.length < SMALL_AFTER || areas.some((one) => rowOf(one) === SMALL_ROW && times.get(one)! > 0));
    /** A leg or back muscle only tried long ago, while they train another one. */
    const isTried = (area: Area): boolean => wholeOf(area) !== area && !isTheirs(area, history, day)
      && areas.some((one) => wholeOf(one) === wholeOf(area) && isTheirs(one, history, day) && optionsFor(one).length > 0);
    /** Lower ones are taken first. */
    const orderOf = (area: Area): number[] => {
      const { score } = need(area);
      if (!isForMuscles) return [Number(isWaiting(area)), restPlace(area), times.get(area)!, duePlace(area), rowOf(area), Number(!hadLittle(area)), -score];
      const nth = times.get(area)! + timesToday.get(area)!;
      const isEnough = nth >= (rowOf(area) === BIG_ROW ? BIG_TIMES : 1);
      return [Number(isWaiting(area)), isEnough || isTried(area) ? SMALL_ROW + 1 : rowOf(area), nth, restPlace(area), duePlace(area), Number(!hadLittle(area)), -score];
    };
    while (found.length < most + after) {
      const [area] = areas.filter(hasOptions).sort(byNumbers(orderOf));
      if (!area) break;
      const weekPlaces = isOdd ? [duePlace(area), Number(!hadLittle(area))] : [0, 0];
      take(area, isForMuscles ? [0] : [Number(isWaiting(area)) * 3 + restPlace(area), rowOf(area), times.get(area)!, ...weekPlaces, -need(area).score]);
    }
    const rest = found.splice(most).map(({ pick }) => pick);
    const known = found.sort(byNumbers(({ shown }) => shown)).map(({ pick }) => pick);
    // A push day does not open with the rear shoulders while it has another one for the chest or the shoulders.
    const isRear = ({ exerciseId }: NextPick): boolean => targets.get(exerciseId)!.has('rear shoulders');
    if (focus === 'push' && known[0] && isRear(known[0]) && !timesToday.get('chest') && !timesToday.get('shoulders')) {
      const press = known.findIndex((pick) => !isRear(pick) && (['chest', 'shoulders'] as const).some((area) => targets.get(pick.exerciseId)!.has(area)));
      if (press > 0) known.unshift(...known.splice(press, 1));
    }
    return [...known, ...rest];
  }
}

/** The exercises that train a muscle mainly, and those that train it a little. */
export function exercisesFor(muscle: Muscle, list: Candidate[]): { main: Candidate[]; little: Candidate[] } {
  return {
    main: list.filter((c) => c.primary.includes(muscle)),
    little: list.filter((c) => !c.primary.includes(muscle) && c.secondary.includes(muscle)),
  };
}
