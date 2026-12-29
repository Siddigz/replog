import { useContext } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigationBar } from './navigationBar';
import { AppProblem, ProblemBar } from './Problem';
import type { Problem } from './Problem';
import { EDGE, colours } from './theme';

interface ScreenProps {
  children: ReactNode;
  footer?: ReactNode;
  /** What went wrong while the screen still has something to show. */
  problem?: Problem | null;
  /** Less space around it, for a screen that has to fit without scrolling. */
  tight?: boolean;
  /** Such as a header that stays at the top. */
  scroll?: Omit<ComponentProps<typeof ScrollView>, 'style' | 'contentContainerStyle'>;
}

/** The space below the footer of a tight screen. What is at its top brings its own. */
export const TIGHT = 8;

/** The frame of a screen: it scrolls, and `footer` stays at the bottom, above the keyboard. */
export function Screen({ children, footer, problem, tight = false, scroll }: ScreenProps) {
  const appProblem = useContext(AppProblem);
  const shown = problem ?? appProblem;
  const { top, bottom } = useSafeAreaInsets();
  const { buttons, space } = useNavigationBar();
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={-bottom} style={[styles.screen, { paddingTop: top }]}>
      {shown && <ProblemBar {...shown} />}
      <ScrollView
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        {...scroll}
        contentContainerStyle={tight
          ? { paddingHorizontal: EDGE }
          : { flexGrow: 1, paddingHorizontal: EDGE, paddingTop: 12, paddingBottom: footer ? 16 : space + 22 }}
      >
        {children}
      </ScrollView>
      {footer && <View style={{ paddingHorizontal: EDGE, paddingBottom: bottom + (tight ? TIGHT : 12) }}>{footer}</View>}
      {!footer && <View style={{ height: buttons }} />}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: colours.background } });
