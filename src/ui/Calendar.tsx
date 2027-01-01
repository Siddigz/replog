import { useRouter } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import type { LocalDate } from '../core/types';
import { DOT_GROUPS, monthPlaces, readCalendar } from '../view/calendar';
import type { CalendarDay, Month } from '../view/calendar';
import { GROUP_COLOURS } from '../view/plates';
import { useApp } from './app';
import { Press } from './Button';
import { useOpenDay } from './day';
import { Header } from './Header';
import { useLive } from './live';
import { readProblem } from './Problem';
import type { Problem } from './Problem';
import { Screen } from './Screen';
import { Failure, Start } from './Start';
import { Heading, Text } from './Text';
import { Toast } from './Toast';
import type { Message } from './Toast';
import { MAX_SCALE, colours } from './theme';

const TILE = 46;
const GAP = 4;
const DOT = 7;
/** The height of the name of a month at the usual size of text, and the space around it. */
const TITLE = 31;
const ABOVE_TITLE = 18;
const BELOW_TITLE = 12;
/** More than fill the screen, so that it is whole from the start. */
const FIRST = 3;

/** Every workout, in months under each other. It opens at the end, which is this month. */
export function Calendar() {
  const app = useApp();
  const router = useRouter();
  const openDay = useOpenDay();
  const [message, setMessage] = useState<Message | null>(null);
  const live = useLive(() => readCalendar(app.store, app.now(), app.timeZone));
  const { value: months, error } = live;
  if (!months) return error ? <Failure error={error} onRetry={live.reload} /> : <Start />;

  const header = <Header title="All workouts" onBack={() => router.back()} />;
  if (months.length === 0) {
    return (
      <Screen problem={readProblem(live)}>
        {header}
        <Text colour="quiet">No earlier workouts yet. They show here once they have ended.</Text>
      </Screen>
    );
  }
  const open = (date: LocalDate) => { openDay(date).catch(() => setMessage({ text: 'That did not work. Try again.' })); };
  return (
    <>
      <Months months={months} problem={readProblem(live)} header={header} onDay={open} />
      <Toast message={message} onDone={() => setMessage(null)} />
    </>
  );
}

interface MonthsProps { months: Month[]; problem: Problem | null; header: ReactNode; onDay(date: LocalDate): void }

function Months({ months, problem, header, onDay }: MonthsProps) {
  const { fontScale } = useWindowDimensions();
  const title = Math.ceil(TITLE * Math.min(Math.max(fontScale, 1), MAX_SCALE));
  const places = useMemo(
    () => monthPlaces(months, { title: ABOVE_TITLE + title + BELOW_TITLE, week: TILE + GAP }), [months, title]);
  // Only for the start. Another one later would take the owner away from where they are. Android stops at the end.
  const [start] = useState(() => ({ index: Math.max(0, months.length - FIRST), offset: { x: 0, y: places.at(-1)!.offset + places.at(-1)!.length } }));

  return (
    <Screen
      problem={problem}
      top={(
        <>
          {header}
          <View importantForAccessibility="no-hide-descendants" style={styles.fixed}>
            <View style={styles.legend}>
              {DOT_GROUPS.map((group) => (
                <View key={group} style={styles.group}>
                  <View style={[styles.dot, { backgroundColor: colours[GROUP_COLOURS[group]] }]} />
                  <Text size={13} colour="quiet" lines={1}>{group}</Text>
                </View>
              ))}
            </View>
            <View style={styles.week}>
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((letter, i) => (
                <View key={i} style={styles.place}><Text size={14} colour="quiet" lines={1}>{letter}</Text></View>
              ))}
            </View>
          </View>
        </>
      )}
      rows={{
        data: months,
        keyExtractor: ({ key }) => key,
        getItemLayout: (_, index) => ({ ...places[index], index }),
        initialScrollIndex: start.index, initialNumToRender: FIRST, contentOffset: start.offset, windowSize: 9,
        renderItem: ({ item }) => <MonthView month={item} titleHeight={title} onDay={onDay} />,
      }}
    />
  );
}

const MonthView = memo(function MonthView({ month, titleHeight, onDay }: { month: Month; titleHeight: number; onDay(date: LocalDate): void }) {
  return (
    <View>
      <View accessible accessibilityRole="header" accessibilityLabel={`${month.title}, ${month.count}`} style={[styles.title, { height: titleHeight }]}>
        <Heading lines={1}>{month.title}</Heading>
        <Text size={15} colour="quiet" lines={1}>{month.count}</Text>
      </View>
      {month.weeks.map((week, i) => (
        <View key={i} style={[styles.week, styles.days]}>
          {week.map((day, weekday) => (
            <View key={weekday} style={styles.place}>
              {/* Android draws square corners when an outline is added later, so such a day is made anew. */}
              {day && <Day key={day.when} day={day} onDay={onDay} />}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
});

function Day({ day: { date, day, when, groups, label }, onDay }: { day: CalendarDay; onDay(date: LocalDate): void }) {
  const outline = when === 'today' && styles.today;
  if (!groups) {
    return (
      <View
        accessible={label !== null} accessibilityLabel={label ?? undefined} importantForAccessibility={label === null ? 'no-hide-descendants' : 'yes'}
        style={[styles.tile, outline]}
      >
        <Text size={15} colour={when === 'today' ? 'text' : when === 'later' ? 'body' : 'steel'} lines={1}>{day}</Text>
      </View>
    );
  }
  return (
    <Press onPress={() => onDay(date)} accessibilityLabel={label ?? undefined} hitSlop={GAP / 2} style={[styles.tile, styles.trained, outline]}>
      <Text kind="strong" size={15} lines={1}>{day}</Text>
      {groups.length > 0 && (
        <View style={[styles.dots, groups.length > 4 && styles.close]}>
          {groups.map((group) => <View key={group} style={[styles.dot, { backgroundColor: colours[GROUP_COLOURS[group]] }]} />)}
        </View>
      )}
    </Press>
  );
}

const styles = StyleSheet.create({
  fixed: { gap: 10, paddingTop: 8, paddingBottom: 6 },
  // On one line also with the largest text.
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 4 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // Half of the space between two days is on each side of them, so that the first and the last are in line with the rest.
  week: { flexDirection: 'row', marginHorizontal: -GAP / 2 },
  days: { height: TILE + GAP },
  place: { flex: 1, paddingHorizontal: GAP / 2, alignItems: 'center' },
  title: { marginTop: ABOVE_TITLE, marginBottom: BELOW_TITLE, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  tile: { width: '100%', height: TILE, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 3 },
  trained: { backgroundColor: colours.button },
  today: { borderWidth: 2, borderColor: colours.text },
  dots: { flexDirection: 'row', gap: 3 },
  // All five fit in the narrowest day.
  close: { gap: 1.5 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
});
