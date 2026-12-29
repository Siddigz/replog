import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EDGE, colours } from './theme';

/** The frame of a screen: it scrolls, and `footer` stays at the bottom, above the keyboard. */
export function Screen({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={-bottom} style={[styles.screen, { paddingTop: top }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: EDGE, paddingTop: 12, paddingBottom: footer ? 16 : bottom + 22 }}
      >
        {children}
      </ScrollView>
      {footer && <View style={{ paddingHorizontal: EDGE, paddingBottom: bottom + 12 }}>{footer}</View>}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: colours.background } });
