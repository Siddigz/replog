import type { ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import type { Unit } from '../core/types';
import { formatNumber } from '../view/numbers';
import { eachSide, loadedPlates, weekPlates } from '../view/plates';
import { Text } from './Text';
import { EDGE, colours } from './theme';

/** `makes` is the weight, when the plates come to less than the one asked for. `height` is that of the largest plate. */
type BarProps = { plates: number[]; unit: Unit; makes?: number | null; height?: number } | { week: { done: string[]; goal: number } };

export const BAR_HEIGHT = 112;

/** One end of a bar, from the left edge of the screen: with the plates to put on, or a plate for each workout this week. */
export function Bar(props: BarProps) {
  const isLargeText = useWindowDimensions().fontScale > 1.1;
  if ('week' in props) {
    const { done, goal } = props.week;
    return (
      <Sleeve isWeek height={104} label={`${done.length} of ${goal} this week`} right={(
        <>
          <Text kind="title" size={30}>{`${done.length} of ${goal}`}</Text>
          <Text>this week</Text>
        </>
      )}>
        {weekPlates(done, goal).map((day, i) => (
          <View key={i} style={[styles.plate, styles.day, day ? styles.done : styles.open]}>
            {day && <Text kind="title" size={day.length > 2 ? 21 : 19} colour="onRed" fit>{day}</Text>}
          </View>
        ))}
      </Sleeve>
    );
  }

  const { plates, unit, makes, height: tallest = BAR_HEIGHT } = props;
  const text = eachSide(plates);
  const size = tallest < BAR_HEIGHT * 0.75 ? 24 : 28;
  // With large text, three short lines leave the plates more room than two, and are no higher than the smallest plates.
  const isNarrow = isLargeText && plates.length > 0 && makes != null;
  return (
    <Sleeve height={tallest} label={`${plates.length ? `Each side: ${text}` : text}${makes == null ? '' : `, makes ${makes} ${unit}`}`} right={(
      <>
        {plates.length > 0
          ? <Text size={isNarrow ? 14 : 16} colour="quiet" style={isNarrow && styles.close}>Each side</Text>
          : <Text kind="title" size={24}>{text}</Text>}
        {makes != null && (
          <Text size={isNarrow ? 14 : 15} colour="quiet" style={isNarrow && styles.close}>
            makes{isNarrow ? '\n' : ' '}{formatNumber(makes)} {unit}
          </Text>
        )}
      </>
    )}>
      {loadedPlates(plates, unit).map(({ weight, times, colour, ink, height, width }, i) => (
        <View key={i} style={[styles.plate, styles.loaded, { height: height * tallest / BAR_HEIGHT, width, backgroundColor: colours[colour] }]}>
          <View style={styles.number}>
            <Text kind="title" size={size} fit style={{ color: ink }}>{weight}</Text>
            {times > 1 && <Text kind="title" size={20} fit style={{ color: ink }}>{`×${times}`}</Text>}
          </View>
        </View>
      ))}
    </Sleeve>
  );
}

function Sleeve({ height, label, right, isWeek, children }: { height: number; label: string; right: ReactNode; isWeek?: boolean; children: ReactNode }) {
  return (
    <View accessible accessibilityLabel={label} style={[styles.bar, { minHeight: height }]}>
      <View style={styles.sleeve}>
        <View style={styles.shaft} />
        <View style={styles.collar} />
        <View style={styles.end} />
        {children}
      </View>
      <View style={[styles.right, isWeek && styles.weekRight]}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center' },
  // The plates get narrower when there are too many.
  sleeve: { flex: 1, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 46 },
  shaft: { position: 'absolute', left: -EDGE, width: EDGE + 38, height: 12, backgroundColor: colours.darkSteel },
  end: {
    position: 'absolute', left: 44, right: 0, height: 18, borderTopRightRadius: 5, borderBottomRightRadius: 5,
    backgroundColor: colours.darkSteel,
  },
  collar: { position: 'absolute', left: 34, width: 10, height: 34, borderRadius: 3, backgroundColor: colours.steel },
  right: { paddingLeft: 12, alignItems: 'flex-end' },
  // Android cuts the tail off a "g" when lines are this close, so it gets room below that is taken back again.
  close: { textAlign: 'right', lineHeight: 15, paddingBottom: 4, marginBottom: -4 },
  weekRight: { width: 122 },
  plate: { flexShrink: 1, borderRadius: 8 },
  loaded: { borderRadius: 7 },
  // Higher than the plate, or `fit` makes the number tiny on the lowest ones.
  number: { position: 'absolute', left: 2, right: 2, top: -20, bottom: -17, alignItems: 'center', justifyContent: 'center' },
  day: { width: 44, height: 104, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center' },
  done: { backgroundColor: colours.red },
  open: { borderWidth: 2, borderStyle: 'dashed', borderColor: colours.steel, backgroundColor: colours.background },
});
