import parts from '../library/parts.json';
import { daysBetween } from './dates';
import { byName } from './names';
import type { LocalDate, Muscle } from './types';

export interface Candidate { id: string; name: string; primary: Muscle[]; secondary: Muscle[]; common: number } // lower = more common
export interface DoneExercise { exerciseId: string; date: LocalDate; sets: number }

/** What a suggestion is for. The muscles are taken in these areas, which rest and are ranked as one. */
export type Area = 'chest' | 'back' | 'legs' | 'shoulders' | 'biceps' | 'triceps' | 'abdominals' | 'calves' | 'forearms'
  | 'lower back' | 'traps' | 'abductors' | 'adductors' | 'neck';
/** Finer than a muscle. Only for choosing an exercise, as the owner finds such names too specific. */
export type Part = keyof typeof parts;
export type Focus = 'push' | 'pull' | 'legs' | 'upper' | 'arms' | 'core' | 'full';

export interface NextPick {
  exerciseId: string;
  /** Why it was picked. The middle chest and the front shoulders go by the area. */
  target: Area | Part;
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
  today: LocalDate;
  /** What the workout is for, if chosen. */
  focus?: Focus | null;
}

interface AreaRule {
  muscles: readonly Muscle[];
  /** The usual days between two workouts of it. */
  gap: number;
  /** After this many days one they do comes before all others. */
  due: number;
  /** Lower ones are shown first. */
  row: number;
}

/** Listed in the order that settles ties. */
export const AREAS: Record<Area, AreaRule> = {
  chest: { muscles: ['chest'], gap: 4, due: 7, row: 0 },
  back: { muscles: ['lats', 'middle back'], gap: 4, due: 7, row: 0 },
  legs: { muscles: ['quadriceps', 'hamstrings', 'glutes'], gap: 5, due: 7, row: 0 },
  shoulders: { muscles: ['shoulders'], gap: 5, due: 7, row: 0 },
  biceps: { muscles: ['biceps'], gap: 6, due: 12, row: 1 },
  triceps: { muscles: ['triceps'], gap: 6, due: 12, row: 1 },
  abdominals: { muscles: ['abdominals'], gap: 8, due: 12, row: 2 },
  calves: { muscles: ['calves'], gap: 8, due: 12, row: 2 },
  forearms: { muscles: ['forearms'], gap: 8, due: 12, row: 2 },
  'lower back': { muscles: ['lower back'], gap: 10, due: 12, row: 2 },
  traps: { muscles: ['traps'], gap: 10, due: 12, row: 2 },
  abductors: { muscles: ['abductors'], gap: 10, due: 12, row: 2 },
  adductors: { muscles: ['adductors'], gap: 10, due: 12, row: 2 },
  neck: { muscles: ['neck'], gap: 10, due: 12, row: 2 },
};
const ALL_AREAS = Object.keys(AREAS) as Area[];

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
  pull: ['back', 'biceps', 'traps', 'forearms'],
  legs: ['legs', 'calves', 'abductors', 'adductors'],
  upper: ['chest', 'shoulders', 'triceps', 'back', 'biceps', 'traps', 'forearms'],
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
const LEAST_WORKOUTS = 2;                 // in this many of them it is one they do, so not one tried once
const RECENT_DAYS = 60;                   // exercises done since then take turns

/** A muscle and an area with the same name are the same. */
type Target = Muscle | Area | Part;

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

/** For each exercise, how long ago it was done and on how many days. */
function pastOf(done: DoneExercise[], today: LocalDate): Map<string, Past> {
  const dates = new Map<string, Set<LocalDate>>();
  for (const { exerciseId, date } of done) dates.set(exerciseId, (dates.get(exerciseId) ?? new Set()).add(date));
  return new Map([...dates].map(([id, days]) => {
    const last = [...days].reduce((latest, date) => (date > latest ? date : latest));
    // Travelling west can leave a workout dated after today, which counts as today.
    return [id, { daysAgo: Math.max(0, daysBetween(last, today)), days: days.size }];
  }));
}

function lastOf(all: Candidate[], past: Map<string, Past>): Map<Target, number> {
  const trained = new Map<Target, number>();
  for (const exercise of all) {
    const daysAgo = past.get(exercise.id)?.daysAgo;
    if (daysAgo === undefined) continue;
    for (const target of targetsOf(exercise)) trained.set(target, Math.min(daysAgo, trained.get(target) ?? daysAgo));
  }
  return trained;
}

/** The days since each muscle, area and part was mainly trained. One that never was is not in it. */
export const lastTrained = (all: Candidate[], done: DoneExercise[], today: LocalDate): Map<Target, number> => lastOf(all, pastOf(done, today));

/** The areas, the one that needs an exercise most first. */
function rank(
  areas: readonly Area[], all: Candidate[], done: DoneExercise[], past: Map<string, Past>, trained: Map<Target, number>, today: LocalDate,
): Area[] {
  const workouts = new Map<LocalDate, string[]>();
  for (const { exerciseId, date } of done) {
    const day = date > today ? today : date;
    const own = workouts.get(day);
    if (own) own.push(exerciseId);
    else workouts.set(day, [exerciseId]);
  }
  const lately = [...workouts].sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, SHARE_WORKOUTS).map(([, ids]) => new Set(ids));
  const ranked = areas.map((area) => {
    const own = all.filter((exercise) => past.has(exercise.id) && works(exercise, area));
    const times = lately.filter((ids) => own.some(({ id }) => ids.has(id))).length;
    const isLittle = all.some((exercise) => (past.get(exercise.id)?.daysAgo ?? Infinity) <= LITTLE_DAYS
      && !works(exercise, area) && AREAS[area].muscles.some((muscle) => exercise.secondary.includes(muscle)));
    const days = trained.get(area) ?? MAX_REST_DAYS;
    const { gap, due } = AREAS[area];
    return {
      area, isDue: days >= due && times >= LEAST_WORKOUTS,
      score: (Math.min(days, MAX_REST_DAYS) / gap - (isLittle ? LITTLE_COST : 0)) * (LEAST_SHARE + times / Math.max(1, lately.length)),
    };
  });
  return ranked.sort((a, b) => Number(b.isDue) - Number(a.isDue) || b.score - a.score).map(({ area }) => area);
}

const byCommon = (a: Candidate, b: Candidate): number => a.common - b.common || byName(a.name, b.name);

/** The first of those that rested longest. One never trained rested longest of all. */
const longestRested = <T extends Target>(targets: readonly T[], rested: Map<Target, number>): T =>
  targets.reduce((best, one) => ((rested.get(one) ?? Infinity) > (rested.get(best) ?? Infinity) ? one : best));

/** The main areas that none of the exercises mainly trains, and then the parts. */
function missingFrom(exercises: Candidate[]): { area: Area; target: Area | Part }[] {
  const has = new Set(exercises.flatMap((exercise) => [...targetsOf(exercise)]));
  return [
    ...MAIN_AREAS.filter((area) => !has.has(area)).map((area) => ({ area, target: area })),
    ...MAIN_PARTS.filter(({ area, part }) => has.has(area) && !has.has(part)).map(({ area, part }) => ({ area, target: part })),
  ];
}

/**
 * Up to three exercises to do next. Areas are ranked by how long they rested for what is usual, and by how often the owner
 * trains them. One that is due comes first. In an area the muscle, and then the part, that rested longest comes first, and
 * its exercises take turns. Only what the owner does or added is offered, except that the last one is New while a main area
 * or part is missing, which is one that nothing they do trains. On a first day it is the most common exercises instead.
 */
export function suggestNext({ all, available, added, fresh, done, current, workouts, today, focus }: NextInput): NextPick[] {
  const areas = focus ? ALL_AREAS.filter((area) => FOCUS_AREAS[focus].includes(area)) : ALL_AREAS;
  const before = pastOf(done, today);
  const isFirst = !all.some(({ id, primary }) => primary.length > 0 && before.has(id));
  const history = [...done, ...current.map((exerciseId) => ({ exerciseId, date: today, sets: 0 }))];
  const past = pastOf(history, today);
  const trained = lastOf(all, past);

  const newPick = isFirst ? null : pickNew();
  const picks = pickKnown(MAX_PICKS - (newPick ? 1 : 0));
  return newPick ? [...picks, newPick] : picks;

  function pickNew(): NextPick | null {
    if (fresh.length === 0) return null;
    const were = missingFrom(all.filter(({ id }) => before.has(id)));
    // This workout had its new one.
    if (all.some((exercise) => current.includes(exercise.id) && were.some(({ target }) => targetsOf(exercise).has(target)))) return null;

    const missing = missingFrom(all.filter(({ id }) => before.has(id) || added.has(id)));
    const isHere = new Set(available.map(({ id }) => id));
    const options = missing.filter(({ area }) => areas.includes(area)).flatMap(({ target }) => {
      const [best] = fresh.filter((exercise) => targetsOf(exercise).has(target))
        .sort((a, b) => a.common - b.common || Number(isHere.has(b.id)) - Number(isHere.has(a.id)) || byName(a.name, b.name));
      return best ? [{ exerciseId: best.id, target, daysAgo: null, isNew: true }] : [];
    });
    return options[workouts % options.length] ?? null;
  }

  function pickKnown(count: number): NextPick[] {
    const left = new Set(available.filter(({ id }) => (isFirst || before.has(id) || added.has(id)) && past.get(id)?.daysAgo !== 0));
    const ranked = rank(areas, all, history, past, trained, today);
    // What was picked already counts as trained last.
    const rested = new Map(trained);
    const found: { area: Area; pick: NextPick }[] = [];

    const pickFor = (area: Area): Candidate | null => {
      let options = [...left].filter((exercise) => works(exercise, area));
      if (options.length === 0) return null;
      const muscle = longestRested(AREAS[area].muscles.filter((one) => options.some(({ primary }) => primary.includes(one))), rested);
      options = options.filter(({ primary }) => primary.includes(muscle));
      const own = PARTS[area]?.filter((part) => options.some((exercise) => partOf(exercise, area) === part));
      const part = own ? longestRested(own, rested) : null;
      options = options.filter((exercise) => partOf(exercise, area) === part);

      const days = ({ id }: Candidate) => past.get(id)?.days ?? 0;
      const recent = options.filter(({ id }) => (past.get(id)?.daysAgo ?? Infinity) <= RECENT_DAYS);
      const [best] = recent.length > 0
        ? recent.sort((a, b) => past.get(b.id)!.daysAgo - past.get(a.id)!.daysAgo || days(b) - days(a) || byCommon(a, b))
        : options.sort((a, b) => days(b) - days(a) || byCommon(a, b));
      left.delete(best);
      for (const target of targetsOf(best)) rested.set(target, -1);
      const target = part && part !== PARTS[area]![0] ? part : area;
      found.push({ area, pick: { exerciseId: best.id, target, daysAgo: trained.get(target) ?? null, isNew: false } });
      return best;
    };
    /** The areas take turns until there are enough or nothing is left. */
    const takeTurns = (turns: Area[]): void => {
      for (let added = true; added && found.length < count;) {
        added = false;
        const covered = new Set<Target>();
        for (const area of turns) {
          if (found.length === count) return;
          const best = covered.has(area) ? null : pickFor(area);
          if (!best) continue;
          added = true;
          for (const target of targetsOf(best)) covered.add(target);
        }
      }
    };

    // On a first day the small ones come after all others, except that a core day has only one other.
    const isLate = (area: Area): boolean => isFirst && focus !== 'core' && !MAIN_AREAS.includes(area);
    // Those trained yesterday come after all others, and those trained today last.
    for (const days of [2, 1, 0]) takeTurns(ranked.filter((area) => !isLate(area) && Math.min(trained.get(area) ?? 2, 2) === days));
    takeTurns(ranked.filter(isLate));
    // The sort is stable, so each row stays in the order picked.
    return found.sort((a, b) => AREAS[a.area].row - AREAS[b.area].row).map(({ pick }) => pick);
  }
}

/** The exercises that train a muscle mainly, and those that train it a little. */
export function exercisesFor(muscle: Muscle, list: Candidate[]): { main: Candidate[]; little: Candidate[] } {
  return {
    main: list.filter((c) => c.primary.includes(muscle)),
    little: list.filter((c) => !c.primary.includes(muscle) && c.secondary.includes(muscle)),
  };
}
