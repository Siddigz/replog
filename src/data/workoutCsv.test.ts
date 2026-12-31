import { beforeEach, describe, expect, it } from 'vitest';
import library from '../library/exercises.json';
import type { Measure } from '../core/types';
import type { Db } from './db';
import { NotFitnotesError, importFitnotes, matchExercises, readImported, removeFitnotes } from './fitnotes';
import type { FitnotesData } from './fitnotes';
import { openNodeDb } from './nodeDb';
import { TABLES, migrate } from './schema';
import { createStore } from './store';
import type { Store } from './store';
import { exportCsv, exportJson } from './transfer';
import { checkClock, csvRows, inUnit, readWorkoutCsv } from './workoutCsv';

// Made-up workouts, in the layouts of real files.
const STRONG_COMMA = `Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE
2026-02-03 18:51:52,"Evening, long",1h 38m,"Bench Press (Barbell)",W,20.0,10,0,0,"a ""quoted""
note","",
2026-02-03 18:51:52,"Evening, long",1h 38m,"Bench Press (Barbell)",1,40.0,5.0,0,0.0,,,
2026-02-03 18:51:52,"Evening, long",1h 38m,"Bench Press (Barbell)",Rest Timer,0,0.0,0,120.0,,,
2026-02-03 18:51:52,"Evening, long",1h 38m,"Bench Press (Barbell)",2,40.0,4.0,0,0.0,,,8
2026-02-03 18:51:52,"Evening, long",1h 38m,"Pull Up (Assisted)",1,55.5,8.0,0,0.0,,,
2026-02-03 18:51:52,"Evening, long",1h 38m,"Plank",1,0,0,0,60.0,,,
2026-02-03 18:51:52,"Evening, long",1h 38m,"Running",1,0,0,3.2,900,,,
`;
const STRONG_UNITS = `Date;Workout Name;Exercise Name;Set Order;Weight;Weight Unit;Reps;RPE;Distance;Distance Unit;Seconds;Notes;Workout Notes;Workout Duration
2026-02-03 09:45:13;"Day A";"Leg Press";1;100;kg;10;7.5;;;0;"";"";58m
2026-02-03 09:45:13;"Day A";"Leg Press";2;225;lbs;8;;;;0;"";"";58m
2026-02-03 09:45:13;"Day A";"Plank";1;;;;;;km;45;;;58m
`;
const STRONG_QUOTED = `"Workout #";"Date";"Workout Name";"Duration (sec)";"Exercise Name";"Set Order";"Weight (kg)";"Reps";"RPE";"Distance (meters)";"Seconds";"Notes";"Workout Notes"
"2";"2026-02-05 19:25:59";"Day B";"4419";"Pull Up (Assisted)";"W";"35.0";"8";"";"";"";"";""
"2";"2026-02-05 19:25:59";"Day B";"4419";"Pull Up (Assisted)";"Note";"";"";"";"";"";"slow";""
"2";"2026-02-05 19:25:59";"Day B";"4419";"Pull Up (Assisted)";"1";"22.5";"10";"";"";"";"";""
`;
const HEVY_HEAD = '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"';
const HEVY = [HEVY_HEAD,
  '"Push","5 Feb 2026, 19:56","5 Feb 2026, 20:58","","Bench Press (Barbell)",,"",0,"warmup",40,10,,,',
  '"Push","5 Feb 2026, 19:56","5 Feb 2026, 20:58","","Bench Press (Barbell)",,"",1,"normal",62.5,8,,0,8.5',
  '"Push","5 Feb 2026, 19:56","5 Feb 2026, 20:58","","Pull Up",0,"",0,"failure",,7,,,',
  '"Push","5 Feb 2026, 19:56","5 Feb 2026, 20:58","","Plank",,"",0,"normal",,,,60,',
  '"Pull","2 Feb 2026, 07:05","2 Feb 2026, 08:00","","Bench Press (Barbell)",,"",0,"normal",60,8,,,',
].join('\r\n');

const read = (text: string): FitnotesData => readWorkoutCsv(text)!;
const setsOf = (data: FitnotesData, name: string) => {
  const { id } = data.exercises.find((one) => one.name === name)!;
  return data.sets.filter(({ exerciseId }) => exerciseId === id).map(({ date, weightKg, weightLb, reps, seconds }) => [date, weightKg ?? weightLb, weightKg === undefined ? 'lb' : 'kg', reps, seconds]);
};

describe('csvRows', () => {
  it('reads quotes, line ends in them, and either delimiter', () => {
    expect(csvRows('\uFEFFa,b\r\n"1,""x""\n2",\r\n\r\nz;,3')).toEqual({ rows: [
      { row: 1, cells: ['a', 'b'] }, { row: 2, cells: ['1,"x"\n2', ''] }, { row: 4, cells: ['z;', '3'] },
    ], open: null });
    expect(csvRows('"a";"b"\n1,5;2').rows.map(({ cells }) => cells)).toEqual([['a', 'b'], ['1,5', '2']]);
    expect(csvRows('')).toEqual({ rows: [], open: null });
    expect(csvRows('a,b\n1,"2\n3,4')).toMatchObject({ open: 2 });
  });
});

describe('a file of Strong', () => {
  it('without a unit has all of its sets, but no rest', () => {
    const data = read(STRONG_COMMA);
    expect(data).toMatchObject({ from: 'strong', asksUnit: true, bodyWeights: [] });
    expect(data.notRead).toBeUndefined();
    expect(data.exercises.map(({ name, measure, sets, notKept }) => [name, measure, sets, notKept])).toEqual([
      ['Bench Press (Barbell)', 'reps', 3, undefined], ['Pull Up (Assisted)', 'reps', 1, undefined], ['Plank', 'time', 1, undefined],
      ['Running', 'reps', 1, { sets: 1, distances: 0 }],
    ]);
    expect(setsOf(data, 'Bench Press (Barbell)').map(([, weight, , reps]) => [weight, reps])).toEqual([[20, 10], [40, 5], [40, 4]]);
    expect(setsOf(data, 'Plank')).toEqual([['2026-02-03', 0, 'lb', null, 60]]);
    expect(setsOf(inUnit(data, 'kg'), 'Bench Press (Barbell)')[1]).toEqual(['2026-02-03', 40, 'kg', 5, null]);
    expect(setsOf(inUnit(data, 'lb'), 'Bench Press (Barbell)')[1]).toEqual(['2026-02-03', 40, 'lb', 5, null]);
  });

  it('with a unit on each row keeps it', () => {
    const data = read(STRONG_UNITS);
    expect(data.asksUnit).toBeUndefined();
    expect(setsOf(data, 'Leg Press')).toEqual([['2026-02-03', 100, 'kg', 10, null], ['2026-02-03', 225, 'lb', 8, null]]);
    expect(setsOf(data, 'Plank')[0].at(-1)).toBe(45);
  });

  it('with the unit in the heading is read too', () => {
    const data = read(STRONG_QUOTED);
    expect(data.asksUnit).toBeUndefined();
    expect(setsOf(data, 'Pull Up (Assisted)')).toEqual([['2026-02-05', 35, 'kg', 8, null], ['2026-02-05', 22.5, 'kg', 10, null]]);
    expect(read(STRONG_QUOTED.replace('"22.5"', '"22,5"'))).toEqual(data);
  });
});

describe('a file of Hevy', () => {
  it('has the oldest workout first, and the unit of its heading', () => {
    const data = read(HEVY);
    expect(data).toMatchObject({ from: 'hevy' });
    expect(setsOf(data, 'Bench Press (Barbell)')).toEqual([
      ['2026-02-02', 60, 'kg', 8, null], ['2026-02-05', 40, 'kg', 10, null], ['2026-02-05', 62.5, 'kg', 8, null],
    ]);
    expect(setsOf(data, 'Pull Up')).toEqual([['2026-02-05', 0, 'kg', 7, null]]);
    expect(setsOf(data, 'Plank')).toEqual([['2026-02-05', 0, 'kg', null, 60]]);
    expect(setsOf(read(HEVY.replace('weight_kg', 'weight_lbs')), 'Pull Up')[0][2]).toBe('lb');
  });

  it.each([
    ['5 Feb 2026, 19:56', '2026-02-05'], ['05 Feb 2026, 19:56', '2026-02-05'], ['Feb 5, 2026, 7:56 PM', '2026-02-05'], ['Feb 5, 2026, 7:56\u202FPM', '2026-02-05'],
    ['14 ott 2026, 20:39', '2026-10-14'], ['25 sept 2025, 17:21', '2025-09-25'], ['26 févr. 2026, 07:00', '2026-02-26'], ['6 Dez. 2026, 07:00', '2026-12-06'],
    ['3 mag 2026, 07:00', '2026-05-03'], ['3 juil. 2026, 07:00', '2026-07-03'], ['3 juin 2026, 07:00', '2026-06-03'], ['3 März 2026, 07:00', '2026-03-03'],
  ])('knows the day in %s', (text, date) => {
    expect(read(HEVY.replaceAll('5 Feb 2026, 19:56', text)).sets.map((set) => set.date)).toContain(date);
  });

  it('finds a set again when the phone wrote the same moment in another way', () => {
    const ids = (text: string) => read(HEVY.replaceAll('5 Feb 2026, 19:56', text)).sets.map(({ id }) => id);
    expect(ids('Feb 5, 2026, 7:56 PM')).toEqual(ids('5 Feb 2026, 19:56'));
    expect(new Set(ids('5 Feb 2026, 19:56')).size).toBe(5);
  });

  it.each(['6 9月 2026, 07:00', '5/2/2026 19:56', '31 Feb 2026, 19:56', 'Feb 5, 2026, 19:56 PM', '5 Foo 2026, 19:56', '5 Marzipan 2026, 19:56', '5 Junk 2026, 19:56', '5 Decem 2026, 19:56', '1 Jan 1970, 19:56', ''])('refuses the date %s', (text) => {
    expect(() => read(HEVY.replaceAll('5 Feb 2026, 19:56', text))).toThrow('RepLog cannot read this file of Hevy: 4 rows are bad, the first is row 2, with a bad date.');
  });
});

describe('what is not understood', () => {
  it('names columns that are not known, and leaves them out', () => {
    expect(read(HEVY.replace('"rpe"', '"tempo"')).notRead).toEqual(['tempo']);
  });

  it.each([
    ['another kind of row', STRONG_COMMA.replace('Rest Timer', 'Tempo'), 'RepLog cannot read this file of Strong: row 4 has a bad set order.'],
    ['a comma that could be for thousands', STRONG_QUOTED.replace('"22.5"', '"1,125"'), 'row 4 has a bad weight.'],
    ['another unit', STRONG_UNITS.replace(';kg;10', ';st;10'), 'row 2 has a bad weight unit.'],
    ['a weight without its unit', STRONG_UNITS.replace(';kg;10', ';;10'), 'row 2 has a bad weight unit.'],
    ['a weight below 0', STRONG_QUOTED.replace('"22.5"', '"-22.5"'), 'row 4 has a bad weight.'],
    ['half a rep', STRONG_COMMA.replace('5.0,0,0.0', '5.5,0,0.0'), 'row 3 has a bad rep count.'],
    ['a row that was cut', `${STRONG_UNITS}2026-02-03 09:45:13;"Day A"`, 'row 5 has a bad number of columns.'],
    ['a quote that never ends', HEVY.replace('"Pull Up",0,""', '"Pull Up",0,"'), 'RepLog cannot read this file of Hevy: row 4 has a'],
    ['a file that was cut in a quote', `${STRONG_UNITS}2026-02-03 09:45:13;"Day`, 'RepLog cannot read this file of Strong: row 5 has a quote that never ends.'],
    ['a day before 1970', STRONG_UNITS.replace('2026-02-03', '1969-02-03'), 'row 2 has a bad date.'],
    ['only the heading', HEVY_HEAD, 'This file of Hevy has no workouts in it.'],
    ['only a rest', STRONG_COMMA.split('\n').filter((line) => /^Date|Rest/.test(line)).join('\n'), 'This file of Strong has no workouts in it.'],
    ['no column for the weight', HEVY.replace('weight_kg', 'weight'), 'This file of Hevy lacks a column that RepLog needs: weight.'],
    ['two columns for the weight', HEVY.replace('"rpe"', '"weight_lbs"'), 'two columns for the same thing'],
  ])('refuses %s', (_, text, why) => {
    expect(() => read(text)).toThrow(NotFitnotesError);
    expect(() => read(text)).toThrow(why);
  });

  it('is no file of these apps', async () => {
    const db = openNodeDb();
    await migrate(db);
    for (const text of ['', 'hello', '"Date";"Weight (kg)"\n"2026-04-01 08:00:00";80.0', await exportCsv(db), await exportJson(db)]) expect(readWorkoutCsv(text)).toBeNull();
  });
});

describe('importing them', () => {
  let db: Db;
  let store: Store;
  beforeEach(async () => {
    db = openNodeDb();
    await migrate(db);
    let ids = 0;
    store = createStore(db, { now: () => 5000, newId: () => `id-${++ids}` });
    await store.seedLibrary();
  });
  const bring = (data: FitnotesData, more: Record<string, string> = {}) => {
    const named: Record<string, string> = {
      'Bench Press (Barbell)': 'Barbell_Bench_Press_-_Medium_Grip', 'Pull Up (Assisted)': 'Pullups', 'Pull Up': 'Pullups', 'Leg Press': 'Leg_Press', ...more,
    };
    return importFitnotes(db, data, new Map(data.exercises.map(({ id, name }) => [id, named[name] ?? 'new'])), 'UTC');
  };
  const rows = (table: string) => db.all<Record<string, string | number | null>>(`SELECT * FROM ${table} WHERE id GLOB 'fn-*' ORDER BY id`);
  const everything = async () => JSON.stringify(await Promise.all(TABLES.map((table) => db.all(`SELECT * FROM ${table} ORDER BY id`))));

  it('keeps the unit, takes assistance as help, and makes one workout of a day', async () => {
    expect(await bring(inUnit(read(STRONG_COMMA), 'kg'))).toMatchObject({ workouts: 1, sets: 5, there: 0 });
    const sets = await db.all<{ weight: number; unit: string }>("SELECT weight, unit FROM sets WHERE exercise_id = 'Pullups'");
    expect(sets).toEqual([{ weight: -55.5, unit: 'kg' }]);
    expect((await rows('workouts')).map(({ id, gym_id }) => [id, gym_id])).toEqual([['fn-w-strong-2026-02-03', null]]);
    expect((await store.workoutStarts()).map(({ imported }) => imported)).toEqual([true]);
  });

  it('adds only what is new in a later file', async () => {
    const older = HEVY.split('\r\n').filter((line) => !line.includes('Push')).join('\r\n');
    expect(await bring(read(older))).toMatchObject({ workouts: 1, sets: 1 });
    expect(await bring(read(HEVY))).toMatchObject({ workouts: 1, sets: 4, there: 1, differing: 0 });
    const before = await everything();
    expect(await bring(read(HEVY))).toMatchObject({ workouts: 0, sets: 0, there: 5 });
    expect(await everything()).toBe(before);
  });

  describe('with the clock of another time zone', () => {
    const moved = (hours: number) => HEVY.replace(/(\d+) Feb 2026, (\d\d):(\d\d)/g, (_, day: string, hour: string, minute: string) => {
      const at = new Date(Date.UTC(2026, 1, Number(day), Number(hour) + hours, Number(minute)));
      return `${at.getUTCDate()} ${at.getUTCMonth() === 1 ? 'Feb' : 'Jan'} 2026, ${at.toISOString().slice(11, 16)}`;
    });

    it.each([1, -8, 13, 5.75])('refuses a later file that would bring every set again: %d h', async (hours) => {
      await bring(read(HEVY));
      const later = read(moved(hours));
      await expect(checkClock(db, later)).rejects.toThrow('To use this file, remove the import first.');
      // Whatever was changed or deleted here since.
      await store.put('sets', { id: `fn-set-hevy-${read(HEVY).sets[0].id}`, weight: 1 });
      await store.remove('sets', `fn-set-hevy-${read(HEVY).sets[1].id}`);
      await expect(checkClock(db, later)).rejects.toThrow(NotFitnotesError);
      await removeFitnotes(db);
      await checkClock(db, later);
      expect(await bring(later)).toMatchObject({ sets: 5 });
      await expect(checkClock(db, read(HEVY))).rejects.toThrow(NotFitnotesError);
    });

    it('says so when the import cannot be removed', async () => {
      await bring(read(HEVY));
      await db.run("INSERT INTO local (key, value) VALUES ('last_sync', '1')");
      await expect(checkClock(db, read(moved(1)))).rejects.toThrow('so it can’t be taken back.');
    });

    it('takes the same file, one with more, one without a workout that was deleted there, and that of the other app', async () => {
      await bring(read(HEVY));
      const lines = HEVY.split('\r\n');
      const more = '"Push","6 Feb 2026, 20:01","6 Feb 2026, 20:58","","Bench Press (Barbell)",,"",0,"normal",62.5,8,,,';
      for (const text of [HEVY, [...lines, more].join('\r\n'), [...lines.slice(0, 5), more].join('\r\n'), [HEVY_HEAD, more].join('\r\n')]) {
        await checkClock(db, read(text));
      }
      await checkClock(db, { ...read(moved(1)), from: 'strong' });
      await checkClock(db, { ...read(moved(1)), from: undefined });
    });

    // A workout a day at 07:00, from January 1 to June 30, over the change to summer time.
    interface Workout { day: number; hour: number; minute?: number }
    const daily: Workout[] = Array.from({ length: 180 }, (_, day) => ({ day, hour: 7 }));
    const fileOf = (workouts: Workout[], exercises = ['Bench Press (Barbell)', 'Leg Press'], sets = 1) => read([HEVY_HEAD, ...workouts.flatMap(({ day, hour, minute = 0 }) => {
      const start = new Date(Date.UTC(2026, 0, 1 + day, hour, minute));
      const text = `${start.getUTCDate()} ${start.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} 2026, ${start.toISOString().slice(11, 16)}`;
      return exercises.flatMap((name) => Array.from({ length: sets }, (_, i) => `"Day","${text}","${text}","","${name}",,"",${i},"normal",60,8,,,`));
    })].join('\n'));

    it.each<[string, Workout[]]>([
      ['one workout deleted there', daily.filter(({ day }) => day !== 20)],
      ['one start corrected by an hour', daily.map((one) => (one.day === 20 ? { ...one, hour: 8 } : one))],
      ['one moved to the next day', daily.filter(({ day }) => day !== 21).map((one) => (one.day === 20 ? { ...one, day: 21 } : one))],
      ['only the newer days', Array.from({ length: 30 }, (_, i) => ({ day: 180 + i, hour: 7 }))],
      ['the last days and newer ones', Array.from({ length: 30 }, (_, i) => ({ day: 175 + i, hour: 7 }))],
    ])('takes a file with %s from someone who trains every day at the same time', async (_, workouts) => {
      await bring(fileOf(daily));
      await checkClock(db, fileOf(workouts));
    });

    it.each([6, -5, 9.5, 17])('refuses a file made after a real trip, with new workouts and other summer times: %d h', async (hours) => {
      await bring(fileOf(daily));
      const later = [...daily, { day: 180, hour: 7 }, { day: 181, hour: 7 }]
        .map(({ day, hour }) => ({ day, hour: Math.floor(hours) + hour + (day > 80 ? 1 : 0) + (day > 95 ? 1 : 0), minute: (hours % 1) * 60 }));
      await expect(checkClock(db, fileOf(later))).rejects.toThrow(NotFitnotesError);
    });

    it.each<[string, Workout[], string[]]>([
      ['other names', daily, ['Bankdrücken', 'Beinpresse']],
      ['starts moved by 7 minutes', daily.map((one) => ({ ...one, minute: 7 })), ['Bench Press (Barbell)', 'Leg Press']],
      ['starts moved by an hour', daily.map((one) => ({ ...one, hour: 8 })), ['Bench Press (Barbell)', 'Leg Press']],
    ])('does little work for a long history: %s', async (_, workouts, exercises) => {
      await bring(fileOf(daily, undefined, 10));
      const later = fileOf(workouts, exercises, 10);
      let made = 0;
      await checkClock(db, later, () => ++made).catch(() => {});
      // 10 days, 2 exercises, and at most 209 clocks: not the 752,400 of every set.
      expect(made).toBeGreaterThan(100);
      expect(made).toBeLessThanOrEqual(10 * 2 * 209);
    });
  });

  it('says that a set differs when the other unit was chosen', async () => {
    const data = read(STRONG_COMMA);
    await bring(inUnit(data, 'lb'));
    expect(await bring(inUnit(data, 'kg'))).toMatchObject({ sets: 0, there: 0, differing: 5 });
  });

  it('never meets the rows of FitNotes or of the other app, and is taken back whole', async () => {
    const clean = await everything();
    const strong = inUnit(read(STRONG_COMMA), 'lb');
    // The same numbers and days, as if from FitNotes.
    const fitnotes: FitnotesData = { ...strong, from: undefined, asksUnit: undefined };
    const hevy: FitnotesData = { ...strong, from: 'hevy' };
    for (const data of [fitnotes, strong, hevy]) expect(await bring(data)).toMatchObject({ workouts: 1, sets: 5, there: 0, differing: 0 });
    for (const data of [fitnotes, strong, hevy]) expect(await bring(data)).toMatchObject({ sets: 0, there: 5 });
    expect(await readImported(db)).toMatchObject({ workouts: 3, sets: 15, isSent: false });
    await removeFitnotes(db);
    expect(await readImported(db)).toBeNull();
    expect(await everything()).toBe(clean);
  });

  it('gives the weight without plates again after it was removed and imported once more, in kg too', async () => {
    const data = read(STRONG_UNITS);
    await bring(data);
    const [machine] = await rows('machines');
    // A set by hand keeps the machine.
    await store.put('workouts', { id: 'w', gym_id: null, date: '2026-04-01', started_at: 5000 });
    await store.logSet({ workoutId: 'w', exerciseId: 'Leg_Press', machineId: String(machine.id), weight: 120, unit: 'kg', reps: 8, seconds: null, suggestedReps: null });
    await store.put('machines', { id: String(machine.id), empty_weight: 20, empty_unit: 'kg' });
    await db.run("UPDATE sets SET weight = round(weight + CASE unit WHEN 'kg' THEN 20 ELSE 44.09 END, 2), updated_at = 5000 WHERE id GLOB 'fn-set-*' AND exercise_id = 'Leg_Press'");
    const weights = () => db.all<{ weight: number; unit: string }>("SELECT weight, unit FROM sets WHERE id GLOB 'fn-set-*' AND exercise_id = 'Leg_Press' ORDER BY position");
    const before = await weights();
    expect(before).toEqual([{ weight: 120, unit: 'kg' }, { weight: 269.09, unit: 'lb' }]);
    await removeFitnotes(db);
    await bring(data);
    expect(await weights()).toEqual(before);
  });
});

it('knows what the usual names of both apps are', () => {
  const named = library.map((one) => ({ ...one, measure: one.measure as Measure }));
  const NAMES = {
    'Bench Press (Barbell)': 'Barbell Bench Press', 'Incline Bench Press (Barbell)': 'Incline Barbell Bench Press', 'Bench Press (Dumbbell)': 'Dumbbell Bench Press',
    'Squat (Barbell)': 'Barbell Squat', 'Lat Pulldown (Cable)': 'Lat Pulldown', 'Pull Up': 'Pull-Up', 'Pull Up (Assisted)': 'Pull-Up', 'Bicep Curl (Dumbbell)': 'Dumbbell Curl',
    'Leg Extension (Machine)': 'Leg Extension', 'Romanian Deadlift (Barbell)': 'Romanian Deadlift', 'Shoulder Press (Dumbbell)': 'Dumbbell Shoulder Press',
    'Lateral Raise (Dumbbell)': 'Dumbbell Lateral Raise', 'Hammer Curl (Dumbbell)': 'Hammer Curl', 'Overhead Press (Barbell)': 'Barbell Overhead Press',
    'Deadlift (Barbell)': 'Deadlift', 'Seated Cable Row': 'Seated Cable Row',
    'Hip Abduction (Machine)': 'Hip Abductor Machine', 'Chest Fly (Machine)': 'Pec Deck', 'Rear Delt Reverse Fly (Machine)': 'Reverse Pec Deck',
    'Calf Press (Machine)': 'Leg Press Calf Raise', 'Triceps Pushdown (Cable - Straight Bar)': 'Triceps Pushdown', 'Triceps Dip (Assisted)': 'Dip',
  };
  const data: FitnotesData = { from: 'strong', exercises: Object.keys(NAMES).map((name, id) => ({ id, name, measure: 'reps', sets: 1 })), sets: [], bodyWeights: [] };
  const found = matchExercises(data, named).map(({ name, exerciseId }) => [name, named.find(({ id }) => id === exerciseId)?.name]);
  expect(Object.fromEntries(found)).toEqual(NAMES);
});
