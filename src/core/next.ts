import parts from '../library/parts.json';
import { daysBetween } from './dates';
import { byName } from './names';
import type { LocalDate, Muscle } from './types';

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
}

export interface NextInput {
  /** Every exercise, to tell what the history trained. */
  all: Candidate[];
  /** What this place has. */
  available: Candidate[];
  /** What they did without saying where, that this place is not known to have. */
  unsure: Candidate[];
  /** The ids of those the owner made, or put on the list of this place by hand. */
  added: ReadonlySet<string>;
  /** What a New one can be, also when this place is not known to have it. Without any there is no New one. */
  fresh: Candidate[];
  /** Before this workout. */
  done: DoneExercise[];
  /** The ids of the exercises of this workout. They count as today, also after midnight. */
  current: string[];
  /** How many workouts there were before this one. What is missing takes turns by it. */
  workouts: number;
  /** The day this workout began. The New one goes by it, so that it stays the same after midnight. */
  started: LocalDate;
  today: LocalDate;
  /** What the workout is for, if chosen. */
  focus?: Focus | null;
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

const MAX_PICKS = 3;
const MAX_REST_DAYS = 14;                 // longer rest does not raise the score
const LITTLE_DAYS = 1;                    // trained a little today or yesterday...
const LITTLE_COST = 0.5;                  // ...takes this off the score
const SHARE_WORKOUTS = 20;                // how often an area is trained goes by the last ones
const LEAST_SHARE = 0.3;                  // what an area not in any of them still counts for
const LEAST_TIMES = 2;                    // done less often it was only tried: a small area in those workouts, a muscle or part on any day
const RECENT_DAYS = 60;                   // exercises done since then take turns, and a muscle done since then was not only tried
const SMALL_AFTER = 2;                    // for any day, a small area comes after this many exercises of the workout...
const SMALL_FIRST_AFTER = 4;              // ...and one that is due comes first after this many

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

interface Past { daysAgo: number; days: number }

/** How long ago each was done and on how many days, for what `keysOf` gives of an exercise. */
function pastOf<K>(done: DoneExercise[], today: LocalDate, keysOf: (exerciseId: string) => Iterable<K>): Map<K, Past> {
  const dates = new Map<K, Set<LocalDate>>();
  for (const { exerciseId, date } of done) {
    for (const key of keysOf(exerciseId)) dates.set(key, (dates.get(key) ?? new Set()).add(date));
  }
  return new Map([...dates].map(([key, days]) => {
    const last = [...days].reduce((latest, date) => (date > latest ? date : latest));
    // Travelling west can leave a workout dated after today, which counts as today.
    return [key, { daysAgo: Math.max(0, daysBetween(last, today)), days: days.size }];
  }));
}

const exercisesIn = (done: DoneExercise[], today: LocalDate) => pastOf(done, today, (id) => [id]);

function targetsIn(all: Candidate[], done: DoneExercise[], today: LocalDate): Map<Target, Past> {
  const targets = new Map(all.map((exercise) => [exercise.id, targetsOf(exercise)]));
  return pastOf(done, today, (id) => targets.get(id) ?? []);
}

/** The days since each muscle, area and part was mainly trained. One that never was is not in it. */
export const lastTrained = (all: Candidate[], done: DoneExercise[], today: LocalDate): Map<Target, number> =>
  new Map([...targetsIn(all, done, today)].map(([target, { daysAgo }]) => [target, daysAgo]));

interface Need { score: number; isDue: boolean }

/** How much each area needs an exercise. */
function needsOf(
  areas: readonly Area[], all: Candidate[], done: DoneExercise[], past: Map<string, Past>, trained: Map<Target, Past>, today: LocalDate,
): Map<Area, Need> {
  const workouts = new Map<LocalDate, string[]>();
  for (const { exerciseId, date } of done) {
    const day = date > today ? today : date;
    const own = workouts.get(day);
    if (own) own.push(exerciseId);
    else workouts.set(day, [exerciseId]);
  }
  const lately = [...workouts].sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, SHARE_WORKOUTS).map(([, ids]) => new Set(ids));
  return new Map(areas.map((area) => {
    const { muscles, gap } = AREAS[area];
    const whole = WHOLE_AREAS.find((one) => AREAS[one].muscles.includes(muscles[0]))!;
    const own = all.filter((exercise) => past.has(exercise.id) && works(exercise, area));
    const times = lately.filter((ids) => own.some(({ id }) => ids.has(id))).length;
    const isLittle = all.some((exercise) => (past.get(exercise.id)?.daysAgo ?? Infinity) <= LITTLE_DAYS
      && !works(exercise, whole) && muscles.some((muscle) => exercise.secondary.includes(muscle)));
    const days = trained.get(area)?.daysAgo ?? MAX_REST_DAYS;
    return [area, {
      isDue: days >= gap && times >= (MAIN_AREAS.includes(whole) ? 1 : LEAST_TIMES),
      score: (Math.min(days, MAX_REST_DAYS) / gap - (isLittle ? LITTLE_COST : 0)) * (LEAST_SHARE + times / Math.max(1, lately.length)),
    }];
  }));
}

const byCommon = (a: Candidate, b: Candidate): number => a.common - b.common || byName(a.name, b.name);

/** The first of those that rested longest. One never trained rested longest of all. One only tried long ago is left out, if it can be. */
function longestRested<T extends Target>(targets: readonly T[], trained: Map<Target, Past>, picked: Set<Target>): T {
  const isTheirs = (target: T): boolean => {
    const { daysAgo, days } = trained.get(target) ?? { daysAgo: Infinity, days: 0 };
    return days >= LEAST_TIMES || daysAgo <= RECENT_DAYS;
  };
  const rested = (target: T): number => (picked.has(target) ? -1 : trained.get(target)?.daysAgo ?? Infinity);
  // A part that should not be missing is always one of them.
  const theirs = targets.some(isTheirs) ? targets.filter((target) => isTheirs(target) || MAIN_PARTS.some(({ part }) => part === target)) : targets;
  return theirs.reduce((best, one) => (rested(one) > rested(best) ? one : best));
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
 * Up to three exercises to do next. Areas that rested come first, then those trained yesterday, then today. Within that one that
 * is due is picked first, and they are shown as big ones, arms and small ones. For any day small ones wait until the end of the
 * workout. In an area the muscle, and then the part, that rested longest comes first, and its exercises take turns. Only what
 * the owner does or added is offered, except that the last one is New while a main area or part is missing, which is one that
 * nothing they do trains. On a first day it is the most common exercises instead.
 */
export function suggestNext({
  all, available, unsure, added, fresh, done, current, workouts, started, today, focus,
}: NextInput): NextPick[] {
  const areas = focus ? ALL_AREAS.filter((area) => FOCUS_AREAS[focus].includes(area)) : WHOLE_AREAS;
  const before = new Set(done.map(({ exerciseId }) => exerciseId));
  const isFirst = !all.some(({ id, primary }) => primary.length > 0 && before.has(id));

  const newPick = isFirst ? null : pickNew();
  const picks = pickKnown(MAX_PICKS - (newPick ? 1 : 0));
  return newPick ? [...picks, newPick] : picks;

  /** It goes by the time before this workout, so that it stays the same in it. */
  function pickNew(): NextPick | null {
    if (fresh.length === 0) return null;
    const were = missingFrom(all.filter(({ id }) => before.has(id)));
    // This workout had its new one.
    if (all.some((exercise) => current.includes(exercise.id) && were.some(({ target }) => targetsOf(exercise).has(target)))) return null;

    const missing = missingFrom(all.filter(({ id }) => before.has(id) || added.has(id)));
    const isHere = new Set(available.map(({ id }) => id));
    const muscles = new Set(areas.flatMap((area) => AREAS[area].muscles));
    const options = missing.filter(({ area }) => AREAS[area].muscles.some((muscle) => muscles.has(muscle))).flatMap(({ area, target }) => {
      const [best] = fresh.filter((exercise) => targetsOf(exercise).has(target))
        .sort((a, b) => a.common - b.common || Number(isHere.has(b.id)) - Number(isHere.has(a.id)) || byName(a.name, b.name));
      return best ? [{ area, pick: { exerciseId: best.id, target, daysAgo: null, isNew: true } }] : [];
    });
    if (options.length === 0) return null;
    const trained = targetsIn(all, done, started);
    const upper = options.find(({ pick }) => pick.target === 'upper chest');
    if (upper && needsOf(['chest'], all, done, exercisesIn(done, started), trained, started).get('chest')!.isDue) return upper.pick;
    const rested = options.filter(({ area }) => (trained.get(area)?.daysAgo ?? Infinity) > LITTLE_DAYS);
    const turns = rested.length > 0 ? rested : options;
    return turns[workouts % turns.length].pick;
  }

  function pickKnown(count: number): NextPick[] {
    const history = [...done, ...current.map((exerciseId) => ({ exerciseId, date: today }))];
    const past = exercisesIn(history, today);
    const trained = targetsIn(all, history, today);
    const needs = needsOf(areas, all, history, past, trained, today);
    const isUnsure = new Set(unsure.map(({ id }) => id));
    const left = new Set([...available, ...unsure].filter(({ id }) => (isFirst || before.has(id) || added.has(id)) && past.get(id)?.daysAgo !== 0));
    const picked = new Set<Target>();
    const found: { area: Area; place: number; turn: number; pick: NextPick }[] = [];

    const optionsFor = (area: Area): Candidate[] => [...left].filter((exercise) => works(exercise, area));
    const pickFor = (area: Area, place: number, turn: number): Candidate | null => {
      let options = optionsFor(area);
      if (options.length === 0) return null;
      const muscle = longestRested(AREAS[area].muscles.filter((one) => options.some(({ primary }) => primary.includes(one))), trained, picked);
      options = options.filter(({ primary }) => primary.includes(muscle));
      const own = PARTS[area]?.filter((part) => options.some((exercise) => partOf(exercise, area) === part));
      const part = own ? longestRested(own, trained, picked) : null;
      const days = ({ id }: Candidate): number => past.get(id)?.days ?? 0;
      const daysAgo = ({ id }: Candidate): number => past.get(id)?.daysAgo ?? Infinity;
      const isRecent = (exercise: Candidate): boolean => daysAgo(exercise) <= RECENT_DAYS;
      const [best] = options.filter((exercise) => partOf(exercise, area) === part).sort((a, b) =>
        Number(isRecent(b)) - Number(isRecent(a)) || Number(isUnsure.has(a.id)) - Number(isUnsure.has(b.id))
        || (isRecent(a) ? daysAgo(b) - daysAgo(a) : 0) || days(b) - days(a) || byCommon(a, b));
      left.delete(best);
      for (const target of targetsOf(best)) picked.add(target);
      const since = (target: Target): number | null => trained.get(target)?.daysAgo ?? null;
      const target = since(part ?? muscle) === since(area) ? area : part ?? muscle;
      found.push({ area, place, turn, pick: { exerciseId: best.id, target, daysAgo: since(target), isNew: false } });
      return best;
    };
    /** The areas take turns until there are enough or nothing is left. */
    const takeTurns = (turns: Area[], place: number, { enough = count, once }: { enough?: number; once?: Area } = {}): void => {
      for (let turn = 0, wasAdded = true; wasAdded && found.length < enough; turn++) {
        wasAdded = false;
        const covered = new Set<Target>();
        for (const area of turns) {
          if (found.length === enough) return;
          const best = covered.has(area) || (area === once && turn > 0) ? null : pickFor(area, place, turn);
          if (!best) continue;
          wasAdded = true;
          for (const target of targetsOf(best)) covered.add(target);
        }
      }
    };

    const need = (area: Area): Need => needs.get(area)!;
    const isSmall = (area: Area): boolean => AREAS[area].row === SMALL_ROW;
    /** 0 when it rested, 1 when it was trained yesterday and 2 when today. */
    const restPlace = (area: Area): number => 2 - Math.min(trained.get(area)?.daysAgo ?? 2, 2);
    const ranked = areas.filter((area) => optionsFor(area).length > 0)
      .sort(byNumbers((area) => [Number(!need(area).isDue), AREAS[area].row, -need(area).score]));

    let waiting: Area[] = [];
    let next: Area | undefined;
    if (!focus) {
      const small = ranked.filter(isSmall);
      const isBigDue = ranked.some((area) => AREAS[area].row === BIG_ROW && need(area).isDue);
      const isFirstNow = current.length >= SMALL_FIRST_AFTER && !isBigDue && small.length > 0 && need(small[0]).isDue;
      if (isFirstNow) takeTurns([small[0]], -1, { enough: 1 });
      // One at a time. The others only take a place that would stay empty.
      if (!isFirstNow && current.length >= SMALL_AFTER) next = [...small].sort(byNumbers((area) => [restPlace(area)]))[0];
      waiting = small;
    }
    for (const place of [0, 1, 2]) {
      takeTurns(ranked.filter((area) => (area === next || !waiting.includes(area)) && restPlace(area) === place), place, { once: next });
    }
    takeTurns(waiting, 3);
    return found.sort(byNumbers(({ area, place, turn }) => [place, AREAS[area].row, turn, -need(area).score])).map(({ pick }) => pick);
  }
}

/** The exercises that train a muscle mainly, and those that train it a little. */
export function exercisesFor(muscle: Muscle, list: Candidate[]): { main: Candidate[]; little: Candidate[] } {
  return {
    main: list.filter((c) => c.primary.includes(muscle)),
    little: list.filter((c) => !c.primary.includes(muscle) && c.secondary.includes(muscle)),
  };
}
