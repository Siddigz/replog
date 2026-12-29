import { useContext } from 'react';
import type { ReactNode } from 'react';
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
}

/** The frame of a screen: it scrolls, and `footer` stays at the bottom, above the keyboard. */
export function Screen({ children, footer, problem }: ScreenProps) {
  const appProblem = useContext(AppProblem);
  const shown = problem ?? appProblem;
  const { top, bottom } = useSafeAreaInsets();
  const { buttons, space } = useNavigationBar();
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={-bottom} style={[styles.screen, { paddingTop: top }]}>
      {shown && <ProblemBar {...shown} />}
      <ScrollView
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: EDGE, paddingTop: 12, paddingBottom: footer ? 16 : space + 22 }}
      >
        {children}
      </ScrollView>
      {footer && <View style={{ paddingHorizontal: EDGE, paddingBottom: bottom + 12 }}>{footer}</View>}
      {!footer && <View style={{ height: buttons }} />}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: colours.background } });
