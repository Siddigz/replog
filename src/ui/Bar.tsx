import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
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
  if ('week' in props) {
    const { done, goal } = props.week;
    return (
      <Sleeve height={104} label={`${done.length} of ${goal} this week`} right={(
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
  const isSmall = plates.length > 3 || plates.length === 0 || makes != null || tallest < BAR_HEIGHT * 0.75;
  return (
    <Sleeve height={tallest} label={`${plates.length ? `Each side: ${text}` : text}${makes == null ? '' : `, makes ${makes} ${unit}`}`} right={(
      <>
        {plates.length > 0 && <Text colour="quiet">Each side</Text>}
        <Text kind="title" size={isSmall ? 24 : 32} style={styles.sum}>{text.replaceAll(' +', '\u00A0+')}</Text>
        {makes != null && <Text size={15} colour="quiet">makes {formatNumber(makes)} {unit}</Text>}
      </>
    )}>
      {loadedPlates(plates, unit).map(({ colour, height, width }, i) => (
        <View key={i} style={[styles.plate, { height: height * tallest / BAR_HEIGHT, width, backgroundColor: colours[colour] }]} />
      ))}
    </Sleeve>
  );
}

function Sleeve({ height, label, right, children }: { height: number; label: string; right: ReactNode; children: ReactNode }) {
  return (
    <View accessible accessibilityLabel={label} style={[styles.bar, { minHeight: height }]}>
      <View style={styles.sleeve}>
        <View style={styles.shaft} />
        <View style={styles.collar} />
        <View style={styles.end} />
        {children}
      </View>
      <View style={styles.right}>{right}</View>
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
  right: { width: 122, paddingLeft: 12, alignItems: 'flex-end' },
  sum: { textAlign: 'right' },
  plate: { flexShrink: 1, borderRadius: 8 },
  day: { width: 44, height: 104, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center' },
  done: { backgroundColor: colours.red },
  open: { borderWidth: 2, borderStyle: 'dashed', borderColor: colours.steel, backgroundColor: colours.background },
});
