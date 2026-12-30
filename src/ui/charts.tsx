import { useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { barChart, firstLabel, lineChart, nearest } from '../view/charts';
import type { Measured, Point } from '../view/charts';
import { formatNumber } from '../view/numbers';
import { Press } from './Button';
import { Card } from './Card';
import { Icon } from './Icon';
import { Text } from './Text';
import { MAX_SCALE, colours } from './theme';

/** A large number with what it is, two in a row. */
export function Tile({ value, label }: { value: string; label: string }) {
  return (
    <Card style={styles.tile}>
      <Text kind="title" size={34} lines={1}>{value}</Text>
      <Text colour="quiet">{label}</Text>
    </Card>
  );
}

interface ChartCardProps {
  title: string;
  /** At the right of the title. */
  side?: string;
  /** Makes `side` a button with an arrow. */
  onSide?(): void;
  children: ReactNode;
}

export function ChartCard({ title, side, onSide, children }: ChartCardProps) {
  return (
    <Card style={styles.card}>
      <View style={styles.top}>
        <Text kind="strong" size={19} lines={2} style={styles.title}>{title}</Text>
        {side && (onSide
          ? <Press onPress={onSide} style={styles.side}><Text kind="strong">{side}</Text><Icon name="forward" size={18} /></Press>
          : <Text colour="quiet">{side}</Text>)}
      </View>
      {children}
    </Card>
  );
}

/** Text centred on a place, or starting or ending there. */
function Label({ x, y, at = 'middle', children }: Point & { at?: 'start' | 'middle'; children: ReactNode }) {
  return <View style={[styles.label, { left: at === 'start' ? x : x - 50, top: y }, at === 'middle' && styles.middle]}>{children}</View>;
}

/** What was tapped, above its place and inside the chart. */
function Detail({ x, y, width, children }: Point & { width: number; children: string }) {
  const left = Math.max(0, Math.min(x - 90, width - 180));
  const place = x < 90 ? 'flex-start' : x > width - 90 ? 'flex-end' : 'center';
  return (
    <View style={[styles.detail, { left, top: Math.max(-10, y - 42), alignItems: place }]}>
      <View style={styles.bubble}><Text size={14} kind="strong" lines={1}>{children}</Text></View>
    </View>
  );
}

/** Measures the width, and says which position was tapped. A second tap there puts it away. */
function Plot({ height, label, places, children }: {
  height: number; label: string; places(width: number): number[]; children(width: number, chosen: number | null): ReactNode;
}) {
  const [width, setWidth] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  return (
    <Pressable
      accessibilityLabel={label} style={{ height }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onPress={({ nativeEvent }) => {
        const next = nearest(places(width), nativeEvent.locationX);
        setChosen(next === chosen ? null : next);
      }}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>{width > 0 && children(width, chosen)}</View>
    </Pressable>
  );
}

const useScale = () => Math.min(useWindowDimensions().fontScale, MAX_SCALE);

interface LineChartProps {
  /** `detail` shows when the point is tapped, such as "Oct 5, 165 lb". */
  points: (Measured & { detail: string })[];
  /** Measured values behind a smoothed line, which then has no dots of its own. There can be more or fewer than points. */
  dots?: Measured[];
  unit: string;
  /** Under the first and the last point. */
  from: string;
  to: string;
}

export function LineChart({ points, dots = [], unit, from, to }: LineChartProps) {
  const scale = useScale();
  if (points.length === 0) return null;
  const axis = 99;
  const place = (width: number) => lineChart(points, dots, { width, height: axis, right: 8 + 58 * scale });
  const last = points.length - 1;
  const now = `${formatNumber(points[last].value)} ${unit}`;
  return (
    <Plot
      height={axis + 4 + 18 * scale} label={`${from} to ${to}, now ${now}`}
      places={(width) => place(width).line.map((point) => point.x)}
    >
      {(width, chosen) => {
        const { line, dots: loose } = place(width);
        const first = formatNumber(points[0].value);
        const beside = dots.length === 0 && last > 0 ? firstLabel(line, { width: first.length * 8.5 * scale, height: 18 * scale }, axis) : null;
        return (
          <>
            <Svg width={width} height={axis + 1}>
              <Path d={`M0 ${axis}H${width}`} stroke={colours.line} strokeWidth={1.5} />
              {loose.map((dot, i) => <Circle key={i} cx={dot.x} cy={dot.y} r={3.7} fill={colours.darkSteel} />)}
              <Path
                d={`M${line.map(({ x, y }) => `${x} ${y}`).join('L')}`} fill="none" stroke={colours.gold} strokeWidth={2.3}
                strokeLinecap="round" strokeLinejoin="round"
              />
              {line.map(({ x, y }, i) => (dots.length === 0 || i === chosen) && (
                <Circle key={i} cx={x} cy={y} r={i === chosen ? 6 : 4.1} fill={colours.gold} stroke={colours.card} strokeWidth={1.8} />
              ))}
            </Svg>
            {beside && <Label {...beside} at="start"><Text size={14} colour="quiet">{first}</Text></Label>}
            <Label x={line[last].x + 9} y={line[last].y - 10 * scale} at="start">
              <Text size={15} kind="strong">{now}</Text>
            </Label>
            <Label x={0} y={axis + 4} at="start"><Text size={13} colour="quiet">{from}</Text></Label>
            {last > 0 && <Label x={line[last].x} y={axis + 4}><Text size={13} colour="quiet">{to}</Text></Label>}
            {chosen !== null && line[chosen] && <Detail {...line[chosen]} width={width}>{points[chosen].detail}</Detail>}
          </>
        );
      }}
    </Plot>
  );
}

interface BarChartProps {
  bars: {
    value: number;
    /** Under the bar. */
    name?: string;
    /** Writes the value above the bar. */
    marked?: boolean;
    /** Shows when the bar is tapped, such as "Week of Oct 5, 2 workouts". */
    detail: string;
  }[];
  /** A dashed line. */
  goal?: number;
  label: string;
}

/** `label` is read out by TalkBack. */
export function BarChart({ bars, goal, label }: BarChartProps) {
  const scale = useScale();
  const top = 2 + 18 * scale;
  const axis = top + 72;
  const place = (width: number) => barChart(bars.map((bar) => bar.value), goal, { width, height: axis, top });
  return (
    <Plot height={axis + 4 + 18 * scale} label={label} places={(width) => place(width).bars.map((bar) => bar.x + bar.width / 2)}>
      {(width, chosen) => {
        const { bars: places, goalY } = place(width);
        return (
          <>
            <Svg width={width} height={axis + 1} style={StyleSheet.absoluteFill}>
              <Path d={`M0 ${axis}H${width}`} stroke={colours.line} strokeWidth={1.5} />
              {goal !== undefined && <Path d={`M0 ${goalY}H${width}`} stroke={colours.steel} strokeWidth={1.4} strokeDasharray="4 4" />}
            </Svg>
            {places.map(({ x, y, width: wide, height }, i) => (
              <View key={i} style={[styles.bar, { left: x, top: y, width: wide, height, opacity: chosen === null || chosen === i ? 1 : 0.55 }]} />
            ))}
            {places.map(({ x, y, width: wide }, i) => {
              const { value, name, marked } = bars[i];
              return [
                marked && <Label key={`value ${i}`} x={x + wide / 2} y={y - 18 * scale}><Text size={14} kind="strong">{formatNumber(value)}</Text></Label>,
                name && <Label key={`name ${i}`} x={x + wide / 2} y={axis + 4}><Text size={13} colour="quiet">{name}</Text></Label>,
              ];
            })}
            {chosen !== null && places[chosen] && (
              <Detail x={places[chosen].x + places[chosen].width / 2} y={places[chosen].y} width={width}>{bars[chosen].detail}</Detail>
            )}
          </>
        );
      }}
    </Plot>
  );
}

/** Bars from left to right, one for each name. `text` is the value written out. */
export function Lengths({ rows }: { rows: { name: string; value: number; text: string }[] }) {
  const scale = useScale();
  const most = Math.max(...rows.map((row) => row.value)) || 1;
  return (
    <View>
      {rows.map(({ name, value, text }, i) => (
        <View key={i} style={styles.length}>
          <Text lines={1} style={{ width: 70 * scale }}>{name}</Text>
          <View style={styles.track}><View style={[styles.fill, { width: `${(value / most) * 100}%` }]} /></View>
          <Text lines={1} style={[styles.amount, { width: 50 * scale }]}>{text}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, paddingHorizontal: 15 },
  card: { borderRadius: 18, paddingHorizontal: 15, paddingTop: 15, paddingBottom: 13 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 },
  // A width of its own, or Android measures a title that just does not fit as one line and leaves out the second.
  title: { flex: 1 },
  // Large enough to press, without making the card taller.
  side: { minHeight: 48, marginVertical: -12, flexDirection: 'row', alignItems: 'center', gap: 4 },
  label: { position: 'absolute' },
  middle: { width: 100, alignItems: 'center' },
  detail: { position: 'absolute', width: 180 },
  bubble: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9, backgroundColor: colours.button },
  bar: { position: 'absolute', borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: colours.gold },
  length: { minHeight: 31, flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { flex: 1 },
  fill: { height: 13, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: colours.gold },
  amount: { textAlign: 'right' },
});
