import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Ellipse, G, Path } from 'react-native-svg';
import type { Muscle } from '../core/types';
import { BODY_HEIGHT, BODY_WIDTH, SHAPES, SIDE_WIDTH, muscleAt } from '../view/body';
import { Text } from './Text';
import { colours as palette } from './theme';

interface BodyProps {
  colours: Partial<Record<Muscle, string>>;
  height: number;
  /** Gets the muscle at the tap, or the closest one. */
  onPress?(muscle: Muscle): void;
}

/** A figure from the front and from the back, with some muscles coloured. */
export function Body({ colours, height, onPress }: BodyProps) {
  const scale = height / BODY_HEIGHT;
  const width = BODY_WIDTH * scale;
  // When it is small, the gaps between the muscles would be most of what shows, so they are drawn thinner. The one
  // between abductors and glutes would still look like an X, so it goes.
  const small = height < 150;
  const wider = (muscle: Muscle) => (!small ? 0 : muscle === 'abductors' ? 2.8 : 1);
  const half = (shapes: typeof SHAPES.front) => shapes.map(({ d, muscle }) => (
    <Path key={muscle} d={d} fill={colours[muscle] ?? palette.body} stroke={colours[muscle] ?? palette.body} strokeWidth={wider(muscle)} />
  ));
  return (
    <Pressable
      disabled={!onPress} accessible={false} style={{ width }}
      onPress={({ nativeEvent: { locationX, locationY } }) => {
        const muscle = muscleAt(locationX / scale, locationY / scale);
        if (muscle) onPress?.(muscle);
      }}
    >
      {/* Without this, a tap would be measured from the part of the drawing that it hit. */}
      <View pointerEvents="none">
        <Svg width={width} height={height} viewBox={`0 0 ${BODY_WIDTH} ${BODY_HEIGHT}`}>
          {[SHAPES.front, SHAPES.back].map((shapes, side) => (
            <G key={side} x={side * SIDE_WIDTH}>
              <Ellipse cx={40} cy={12} rx={9} ry={11} fill={palette.body} />
              <G>{half(shapes)}</G>
              <G transform={`matrix(-1 0 0 1 ${SIDE_WIDTH} 0)`}>{half(shapes)}</G>
            </G>
          ))}
        </Svg>
        <View style={styles.sides}>
          {['Front', 'Back'].map((side) => (
            <Text key={side} size={height < 150 ? 13 : 16} colour="quiet" lines={1} style={styles.side}>{side}</Text>
          ))}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sides: { flexDirection: 'row', marginTop: 3 },
  side: { flex: 1, textAlign: 'center' },
});
