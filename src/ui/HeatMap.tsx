import { StyleSheet, View } from 'react-native';
import type { LocalDate } from '../core/types';
import { Text } from './Text';
import { colours } from './theme';

/** Each week starts on Sunday, and the last week is the current one. */
export interface HeatMapProps { weeks: { date: LocalDate; trained: boolean; future: boolean; today: boolean }[][] }

export function HeatMap({ weeks }: HeatMapProps) {
  const trained = weeks.flat().filter((day) => day.trained).length;
  return (
    <View accessible accessibilityLabel={`Trained on ${trained} days in the last ${weeks.length} weeks`} style={styles.map}>
      <View style={styles.names}>
        {['', 'Mon', '', 'Wed', '', 'Fri', ''].map((name, i) => (
          <View key={i} style={styles.name}>{name && <Text size={13} colour="quiet" lines={1}>{name}</Text>}</View>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0].date} style={styles.week}>
          {week.map(({ date, trained: on, future, today }) => (
            <View
              key={date}
              style={[styles.day, future ? styles.future : on && styles.trained, today && styles.today]}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  map: { flexDirection: 'row', gap: 4 },
  names: { minWidth: 32, gap: 4 },
  name: { height: 20, justifyContent: 'center' },
  week: { flex: 1, gap: 4 },
  day: { height: 20, borderRadius: 5, backgroundColor: colours.card },
  trained: { backgroundColor: colours.gold },
  future: { backgroundColor: 'transparent' },
  today: { boxShadow: `0 0 0 2px ${colours.text}` },
});
