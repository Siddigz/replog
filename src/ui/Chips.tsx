import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { scrollToShow } from '../view/chips';
import { Press } from './Button';
import { Text } from './Text';
import { EDGE, colours } from './theme';

interface ChipsProps<Key extends string> {
  options: { key: Key; text: string }[];
  chosen: Key | null;
  onChoose(key: Key): void;
  /** Spreads a few short options over the whole width. */
  fill?: boolean;
  /** What comes after the last one, such as a plus button. */
  end?: ReactNode;
}

/**
 * A row to choose one from. It scrolls sideways when it is too long, up to the edges of the screen. The chosen one is
 * brought into sight.
 */
export function Chips<Key extends string>({ options, chosen, onChoose, fill, end }: ChipsProps<Key>) {
  const scroll = useRef<ScrollViewInstance>(null);
  const row = useRef({ offset: 0, room: 0 });
  const places = useRef(new Map<Key, { x: number; width: number }>());

  const showChosen = () => {
    const place = chosen === null ? undefined : places.current.get(chosen);
    if (!place || row.current.room === 0) return;
    const x = scrollToShow(place, row.current, EDGE);
    if (x !== null) scroll.current?.scrollTo({ x });
  };
  useEffect(showChosen, [chosen]);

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
      {options.map(({ key, text }) => (
        <Press
          key={key} onPress={() => onChoose(key)} accessibilityState={{ selected: key === chosen }}
          onLayout={({ nativeEvent }) => {
            places.current.set(key, nativeEvent.layout);
            if (key === chosen) showChosen();
          }}
          style={[styles.chip, fill && styles.fill, key === chosen && styles.chosen]}
        >
          <Text kind="strong" lines={1} colour={key === chosen ? 'background' : 'text'}>{text}</Text>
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
    minHeight: 48, maxWidth: 240, minWidth: 48, borderRadius: 24, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colours.card,
  },
  fill: { flexGrow: 1, paddingHorizontal: 8 },
  chosen: { backgroundColor: colours.text },
});
