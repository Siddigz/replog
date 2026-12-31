import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { LocalDate } from '../core/types';
import type { MapDay } from '../view/home';
import { dayAt } from '../view/past';
import { Text } from './Text';
import { colours } from './theme';

/** Each week starts on Sunday, and the last week is the current one. */
export interface HeatMapProps {
  weeks: MapDay[][];
  /** Gets the day with a workout that is closest to a touch. */
  onDay?(date: LocalDate): void;
}

const CELL = 20;
const GAP = 4;

export function HeatMap({ weeks, onDay }: HeatMapProps) {
  const [width, setWidth] = useState(0);
  const trained = weeks.flat().filter((day) => day.trained).length;
  return (
    <View style={styles.map}>
      <View style={styles.names} importantForAccessibility="no-hide-descendants">
        {['', 'Mon', '', 'Wed', '', 'Fri', ''].map((name, i) => (
          <View key={i} style={styles.name}>{name && <Text size={13} colour="quiet" lines={1}>{name}</Text>}</View>
        ))}
      </View>
      <Pressable
        accessibilityLabel={`Trained on ${trained} ${trained === 1 ? 'day' : 'days'} in the last ${weeks.length} weeks`} style={styles.weeks} hitSlop={12} disabled={!onDay}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onPress={({ nativeEvent: { locationX: x, locationY: y } }) => {
          const date = dayAt(weeks, { x, y }, { width, cell: CELL, gap: GAP });
          if (date) onDay?.(date);
        }}
      >
        {weeks.map((week) => (
          // Without its own touches, so that they are measured from the corner of the map.
          <View key={week[0].date} pointerEvents="none" style={styles.week}>
            {week.map(({ date, trained: on, future, today }) => (
              <View
                // Android draws square corners when an outline or a colour is added later, so such a square is made anew.
                key={`${date} ${future} ${today}`}
                style={[styles.day, future ? styles.future : on && styles.trained, today && styles.today]}
              />
            ))}
          </View>
        ))}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  map: { flexDirection: 'row', gap: GAP },
  names: { minWidth: 32, gap: GAP },
  name: { height: CELL, justifyContent: 'center' },
  weeks: { flex: 1, flexDirection: 'row', gap: GAP },
  week: { flex: 1, gap: GAP },
  day: { height: CELL, borderRadius: 5, backgroundColor: colours.card },
  trained: { backgroundColor: colours.gold },
  future: { backgroundColor: 'transparent' },
  today: { boxShadow: `0 0 0 2px ${colours.text}` },
});
