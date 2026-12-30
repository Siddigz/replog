import { describe, expect, it } from 'vitest';
import { addDays, daysBetween } from './dates';
import { DEFAULT_REMINDERS, planReminders, remindersByDay, usualTime } from './reminders';

type Input = Parameters<typeof planReminders>[0];

// 2026-07-06 is a Monday.
const base: Input = {
  now: { date: '2026-07-06', minute: 600 },
  workoutDates: ['2026-07-06'],
  usual: null,
  settings: { weeklyGoal: 0, daysOff: 3, fixedMinute: null },
  quietUntil: null,
};

const plan = (
  changes: Partial<Omit<Input, 'settings'>> = {},
  settings: Partial<Input['settings']> = {},
) => planReminders({ ...base, ...changes, settings: { ...base.settings, ...settings } });

const times = (count: number, minute: number): number[] => Array<number>(count).fill(minute);

describe('usualTime', () => {
  it('needs 5 starts', () => {
    expect(usualTime(times(4, 420))).toBeNull();
    expect(usualTime(times(5, 420))).toEqual({ part: 'morning', minute: 420 });
  });

  it('uses the last 15 starts', () => {
    expect(usualTime([...times(8, 1050), ...times(7, 1100)])).toEqual({ part: 'evening', minute: 1050 });
    expect(usualTime([1100, ...times(8, 1050), ...times(7, 1100)])).toEqual({ part: 'evening', minute: 1050 });
  });

  it('counts a start before 11:00 as morning', () => {
    expect(usualTime(times(5, 659))?.part).toBe('morning');
    expect(usualTime(times(5, 660))?.part).toBe('afternoon');
  });

  it('counts a start from 17:00 as evening', () => {
    expect(usualTime(times(5, 1019))?.part).toBe('afternoon');
    expect(usualTime(times(5, 1020))?.part).toBe('evening');
  });

  it('takes the median of the most frequent part, rounded half up', () => {
    expect(usualTime([1080, 420, 430, 440, 425])).toEqual({ part: 'morning', minute: 428 });
    expect(usualTime([900, 700, 800, 710, 720])).toEqual({ part: 'afternoon', minute: 720 });
  });

  it('gives a tie to the most recent start among the tied parts', () => {
    expect(usualTime([420, 420, 1100, 1100, 700])).toEqual({ part: 'evening', minute: 1100 });
    expect(usualTime([1100, 1100, 420, 420, 700])).toEqual({ part: 'morning', minute: 420 });
  });

  it('does not change its input', () => {
    const starts = Object.freeze([440, 420, 430, 425, 450]) as number[];
    expect(usualTime(starts)).toEqual({ part: 'morning', minute: 430 });
  });
});

describe('planReminders first due day', () => {
  it('is the day the days off are reached', () => {
    expect(plan()[0])
      .toEqual({ date: '2026-07-08', minute: 1200, forDate: '2026-07-09', reason: 'days-off', days: 3 });
  });

  it('can be today', () => {
    expect(plan({ workoutDates: ['2026-07-03'] }, { fixedMinute: 1080 })[0])
      .toEqual({ date: '2026-07-06', minute: 1080, forDate: '2026-07-06', reason: 'days-off', days: 3 });
    expect(plan({ workoutDates: ['2026-07-04'] }, { fixedMinute: 1080 })[0].forDate).toBe('2026-07-07');
  });

  it('is when every day left is needed for the weekly goal', () => {
    const p = plan({ now: { date: '2026-07-09', minute: 600 }, workoutDates: ['2026-07-09'] }, { weeklyGoal: 3 });
    expect(p[0]).toMatchObject({ forDate: '2026-07-11', reason: 'weekly-goal', days: 2 });
  });

  it('is not today when today already has a workout', () => {
    expect(planReminders({ ...base, now: { date: '2026-07-12', minute: 600 },
      workoutDates: ['2026-07-12'], settings: DEFAULT_REMINDERS })[0])
      .toEqual({ date: '2026-07-14', minute: 1200, forDate: '2026-07-15', reason: 'days-off', days: 3 });
  });

  it('is still required after a due day whose moment has passed', () => {
    expect(planReminders({ ...base, now: { date: '2026-07-12', minute: 600 },
      workoutDates: ['2026-07-11'], settings: DEFAULT_REMINDERS })[0])
      .toEqual({ date: '2026-07-13', minute: 1200, forDate: '2026-07-14', reason: 'days-off', days: 3 });
  });

  it('is days-off when both rules apply', () => {
    const p = plan({ workoutDates: ['2026-07-05'] }, { weeklyGoal: 7, daysOff: 1, fixedMinute: 1080 });
    expect(p[0]).toMatchObject({ forDate: '2026-07-06', reason: 'days-off', days: 1 });
  });

  it('waits for the next week once the goal is met', () => {
    expect(plan({}, { weeklyGoal: 1, daysOff: 30 })[0])
      .toMatchObject({ forDate: '2026-07-19', reason: 'weekly-goal', days: 1 });
  });

  it('does not count last week towards this one', () => {
    expect(plan({ workoutDates: ['2026-07-05'] }, { weeklyGoal: 1, daysOff: 30 })[0])
      .toMatchObject({ forDate: '2026-07-12', reason: 'weekly-goal', days: 1 });
  });

  it('has no weekly rule with a goal of 0', () => {
    expect(plan({}, { daysOff: 30 })[0])
      .toMatchObject({ forDate: '2026-08-05', reason: 'days-off', days: 30 });
  });

  it('counts a day once towards the goal', () => {
    const p = plan(
      { now: { date: '2026-07-09', minute: 600 }, workoutDates: ['2026-07-09', '2026-07-09', '2026-07-09'] },
      { weeklyGoal: 3 },
    );
    expect(p[0]).toMatchObject({ forDate: '2026-07-11', days: 2 });
  });

  it('finds the last workout in unsorted dates', () => {
    expect(plan({ workoutDates: ['2026-07-06', '2026-07-01'] })[0].forDate).toBe('2026-07-09');
  });

  it('treats dates after today as today', () => {
    expect(plan({ workoutDates: ['2026-07-08'] })).toEqual(plan());
    const p = plan(
      { now: { date: '2026-07-09', minute: 600 }, workoutDates: ['2026-07-09', '2026-07-12'] },
      { weeklyGoal: 3 },
    );
    expect(p[0]).toMatchObject({ forDate: '2026-07-11', reason: 'weekly-goal', days: 2 });
  });
});

describe('planReminders time', () => {
  it('is 20:00 the evening before for a morning person', () => {
    expect(plan({ usual: { part: 'morning', minute: 420 } })[0])
      .toMatchObject({ date: '2026-07-08', minute: 1200, forDate: '2026-07-09' });
  });

  it('is two hours before an afternoon or evening usual time, the same day', () => {
    expect(plan({ usual: { part: 'afternoon', minute: 840 } })[0])
      .toMatchObject({ date: '2026-07-09', minute: 720 });
    expect(plan({ usual: { part: 'evening', minute: 1110 } })[0])
      .toMatchObject({ date: '2026-07-09', minute: 990 });
  });

  it('is the fixed minute on the day itself when one is set', () => {
    expect(plan({ usual: { part: 'evening', minute: 1110 } }, { fixedMinute: 720 })[0])
      .toMatchObject({ date: '2026-07-09', minute: 720 });
  });

  it('is never before 08:00', () => {
    for (const [fixedMinute, minute] of [[0, 480], [479, 480], [480, 480], [481, 481]]) {
      expect(plan({}, { fixedMinute })[0].minute).toBe(minute);
    }
  });

  it('is never after 22:00', () => {
    for (const [fixedMinute, minute] of [[1319, 1319], [1320, 1320], [1321, 1320]]) {
      expect(plan({}, { fixedMinute })[0].minute).toBe(minute);
    }
  });
});

describe('planReminders skipping', () => {
  it('skips a moment that has passed, including now', () => {
    expect(plan({ now: { date: '2026-07-08', minute: 1199 } })[0].date).toBe('2026-07-08');
    expect(plan({ now: { date: '2026-07-08', minute: 1200 } })[0])
      .toMatchObject({ date: '2026-07-09', forDate: '2026-07-10', days: 4 });
  });

  it('skips a reminder that falls on a workout day', () => {
    expect(plan({}, { daysOff: 1 })[0])
      .toMatchObject({ date: '2026-07-07', forDate: '2026-07-08', days: 2 });
  });

  it('skips the day of a workout that has only just been started', () => {
    const changes = { workoutDates: ['2026-07-01'], quietUntil: null };
    expect(plan(changes, { fixedMinute: 1200 })[0].date).toBe('2026-07-06');
    expect(plan({ ...changes, startedOn: '2026-07-06' }, { fixedMinute: 1200 })[0]).toMatchObject({ date: '2026-07-07', days: 6 });
    // Travelling west can leave it dated after today.
    expect(plan({ ...changes, startedOn: '2026-07-07' }, { fixedMinute: 1200 })[0].date).toBe('2026-07-07');
  });

  it('keeps nothing dated before quietUntil', () => {
    expect(plan({ quietUntil: '2026-07-09' })[0])
      .toMatchObject({ date: '2026-07-09', forDate: '2026-07-10' });
    expect(plan({ quietUntil: '2026-07-13' })[0])
      .toEqual({ date: '2026-07-13', minute: 1200, forDate: '2026-07-14', reason: 'days-off', days: 8 });
  });

  it('starts a long break with the next possible reminder', () => {
    expect(plan({ workoutDates: ['2026-01-07'] }).slice(0, 4).map((r) => r.date))
      .toEqual(['2026-07-06', '2026-07-07', '2026-07-08', '2026-07-15']);
  });
});

describe('planReminders schedule', () => {
  it('is three daily reminders, then one a week', () => {
    expect(plan().slice(0, 5).map((r) => r.date))
      .toEqual(['2026-07-08', '2026-07-09', '2026-07-10', '2026-07-17', '2026-07-24']);
  });

  it('goes up to 182 days ahead, by the date of the reminder', () => {
    const p = plan({ quietUntil: '2026-07-11' });
    const last = p[p.length - 1];
    expect(p).toHaveLength(28);
    expect(daysBetween('2026-07-06', last.date)).toBe(182);
    expect(last.forDate).toBe(addDays('2026-07-06', 183));
  });

  it('stops before going past 182 days', () => {
    const p = plan({ quietUntil: '2026-07-12' });
    expect(daysBetween('2026-07-06', p[p.length - 1].date)).toBe(176);
    expect(plan({ quietUntil: addDays('2026-07-06', 183) })).toEqual([]);
  });

  it('gives each later reminder its own days since the last workout', () => {
    expect(plan().slice(0, 4).map((r) => [r.reason, r.days]))
      .toEqual([['days-off', 3], ['days-off', 4], ['days-off', 5], ['days-off', 12]]);
  });

  it('starts later weeks with no workouts done', () => {
    expect(plan({}, { weeklyGoal: 5, daysOff: 30 }).slice(0, 4).map((r) => [r.forDate, r.reason, r.days]))
      .toEqual([
        ['2026-07-09', 'weekly-goal', 4],
        ['2026-07-10', 'weekly-goal', 4],
        ['2026-07-11', 'weekly-goal', 4],
        ['2026-07-18', 'weekly-goal', 5],
      ]);
  });

  it('falls back to days since the last workout when neither rule applies', () => {
    const p = plan(
      { now: { date: '2026-07-09', minute: 600 }, workoutDates: ['2026-07-09'] },
      { weeklyGoal: 3, daysOff: 30 },
    );
    expect(p.slice(0, 4).map((r) => [r.forDate, r.reason, r.days]))
      .toEqual([
        ['2026-07-11', 'weekly-goal', 2],
        ['2026-07-12', 'weekly-goal', 2],
        ['2026-07-13', 'days-off', 4],
        ['2026-07-20', 'days-off', 11],
      ]);
  });

  it('is empty with no workouts', () => {
    expect(plan({ workoutDates: [] }, { weeklyGoal: 7 })).toEqual([]);
  });

  it('does not change its input', () => {
    const workoutDates = Object.freeze(['2026-07-08', '2026-07-01', '2026-07-01']) as string[];
    const settings = Object.freeze({ ...base.settings });
    expect(planReminders(Object.freeze({ ...base, workoutDates, settings }))).toEqual(plan());
  });
});

describe('remindersByDay', () => {
  it('has every day from the next possible one, and says which are due and planned', () => {
    const days = remindersByDay(base);
    expect(days.slice(0, 5).map((day) => [day.date, day.isDue, day.isPlanned])).toEqual([
      ['2026-07-07', false, false], ['2026-07-08', true, true], ['2026-07-09', true, true], ['2026-07-10', true, true],
      ['2026-07-11', true, false],
    ]);
    expect(days).toHaveLength(182);
  });

  it('plans the same as planReminders', () => {
    const planned = remindersByDay(base).filter((day) => day.isPlanned);
    expect(planned.map(({ isDue, isPlanned, ...reminder }) => reminder)).toEqual(plan());
  });
});

describe('DEFAULT_REMINDERS', () => {
  it('is 3 a week, 3 days off and no fixed time', () => {
    expect(DEFAULT_REMINDERS).toEqual({ weeklyGoal: 3, daysOff: 3, fixedMinute: null });
  });
});
