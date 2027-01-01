import { useContext } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { FlatList, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import type { FlatListProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigationBar } from './navigationBar';
import { AppProblem, ProblemBar } from './Problem';
import type { Problem } from './Problem';
import { EDGE, colours } from './theme';

/** Rows that are only drawn when they are near what is in sight. With `stickyHeaderIndices` [0] the children stay at the top. */
type Rows<Item> = Pick<
  FlatListProps<Item>,
  'data' | 'renderItem' | 'keyExtractor' | 'ListFooterComponent' | 'onEndReached' | 'stickyHeaderIndices'
  | 'getItemLayout' | 'initialScrollIndex' | 'initialNumToRender' | 'contentOffset' | 'windowSize'
>;

interface ScreenProps<Item> {
  children?: ReactNode;
  /** Stays above what scrolls. */
  top?: ReactNode;
  footer?: ReactNode;
  /** What went wrong while the screen still has something to show. */
  problem?: Problem | null;
  /** Less space around it, for a screen that has to fit without scrolling. */
  tight?: boolean;
  /** Such as a header that stays at the top. */
  scroll?: Omit<ComponentProps<typeof ScrollView>, 'style' | 'contentContainerStyle'>;
  /** For a long list, below the children. */
  rows?: Rows<Item>;
}

/** The space below the footer of a tight screen. What is at its top brings its own. */
export const TIGHT = 8;

/** The frame of a screen: it scrolls, and `footer` stays at the bottom, above the keyboard. */
export function Screen<Item = never>({ children, top: fixed, footer, problem, tight = false, scroll, rows }: ScreenProps<Item>) {
  const appProblem = useContext(AppProblem);
  const shown = problem ?? appProblem;
  const { top, bottom } = useSafeAreaInsets();
  const { buttons, space } = useNavigationBar();
  const frame = {
    keyboardShouldPersistTaps: 'handled', showsVerticalScrollIndicator: false,
    contentContainerStyle: tight
      ? { paddingHorizontal: EDGE }
      : { flexGrow: 1, paddingHorizontal: EDGE, paddingTop: fixed ? 0 : 12, paddingBottom: footer ? 16 : space + 22 },
  } as const;
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={-bottom} style={[styles.screen, { paddingTop: top }]}>
      {shown && <ProblemBar {...shown} />}
      {fixed && <View style={styles.fixed}>{fixed}</View>}
      {rows
        ? <FlatList {...frame} {...rows} ListHeaderComponent={<>{children}</>} />
        : <ScrollView {...frame} {...scroll}>{children}</ScrollView>}
      {footer && <View style={{ paddingHorizontal: EDGE, paddingBottom: bottom + (tight ? TIGHT : 12) }}>{footer}</View>}
      {!footer && <View style={{ height: buttons }} />}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colours.background },
  fixed: { paddingHorizontal: EDGE, paddingTop: 12 },
});
