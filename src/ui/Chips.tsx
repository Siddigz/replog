import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { scrollToShow } from '../view/chips';
import { Press } from './Button';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import { Text } from './Text';
import { EDGE, colours } from './theme';

interface ChipsProps<Key extends string> {
  options: { key: Key; text: string; icon?: IconName }[];
  /** A list where several can be chosen. */
  chosen: Key | null | readonly Key[];
  onChoose(key: Key): void;
  /** Spreads a few short options over the whole width. */
  fill?: boolean;
  /** What comes before the first one. */
  start?: ReactNode;
  /** What comes after the last one, such as a plus button. */
  end?: ReactNode;
  /** `button` on a sheet. */
  colour?: 'card' | 'button';
}

/**
 * A row to choose from. It scrolls sideways when it is too long, up to the edges of the screen. The chosen one is
 * brought into sight.
 */
export function Chips<Key extends string>({ options, chosen, onChoose, fill, start, end, colour = 'card' }: ChipsProps<Key>) {
  const scroll = useRef<ScrollViewInstance>(null);
  const row = useRef({ offset: 0, room: 0 });
  const places = useRef(new Map<Key, { x: number; width: number }>());

  const isChosen = (key: Key) => (Array.isArray(chosen) ? chosen.includes(key) : key === chosen);
  const single = Array.isArray(chosen) ? null : chosen as Key | null;
  const showChosen = () => {
    const place = single === null ? undefined : places.current.get(single);
    if (!place || row.current.room === 0) return;
    const x = scrollToShow(place, row.current, EDGE);
    if (x !== null) scroll.current?.scrollTo({ x });
  };
  useEffect(showChosen, [single]);

  return (
    <ScrollView
      ref={scroll}
      onLayout={({ nativeEvent }) => {
        row.current.room = nativeEvent.layout.width;
        showChosen();
      }}
      onScroll={({ nativeEvent }) => { row.current.offset = nativeEvent.contentOffset.x; }} scrollEventThrottle={16}
      horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      style={styles.scroll} contentContainerStyle={styles.row}
    >
      {start}
      {options.map(({ key, text, icon }) => (
        <Press
          key={key} onPress={() => onChoose(key)} accessibilityState={{ selected: isChosen(key) }}
          onLayout={({ nativeEvent }) => {
            places.current.set(key, nativeEvent.layout);
            if (key === single) showChosen();
          }}
          style={[styles.chip, { backgroundColor: colours[colour] }, fill && styles.fill, isChosen(key) && styles.chosen]}
        >
          {icon && <Icon name={icon} size={20} colour={isChosen(key) ? 'background' : 'text'} />}
          <Text kind="strong" lines={1} style={styles.text} colour={isChosen(key) ? 'background' : 'text'}>{text}</Text>
        </Press>
      ))}
      {end}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, marginHorizontal: -EDGE },
  row: { flexGrow: 1, gap: 7, paddingHorizontal: EDGE },
  chip: {
    minHeight: 48, maxWidth: 240, minWidth: 48, borderRadius: 24, paddingHorizontal: 16,
    flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
  },
  text: { flexShrink: 1 },
  fill: { flexGrow: 1, paddingHorizontal: 8 },
  chosen: { backgroundColor: colours.text },
});
