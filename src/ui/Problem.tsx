import { createContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from './Button';
import { Text } from './Text';
import { EDGE, colours } from './theme';

export interface Problem { text: string; onRetry(): void }

/** Something wrong with the whole app. Every Screen shows it. */
export const AppProblem = createContext<Problem | null>(null);

/** What to give a Screen as `problem`, for what `useLive` gives. */
export function readProblem({ error, reload }: { error: Error | null; reload(): void }): Problem | null {
  return error && { text: 'This could not be updated and may be out of date.', onRetry: reload };
}

/** Stays at the top of a screen, above what it shows, until trying again works. */
export function ProblemBar({ text, onRetry }: Problem) {
  return (
    <View accessibilityLiveRegion="polite" style={styles.bar}>
      <Text style={styles.text}>{text}</Text>
      <Button kind="outline" text="Try again" onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: EDGE, marginTop: 8, padding: 10, paddingLeft: 16,
    borderRadius: 14, backgroundColor: colours.button,
  },
  text: { flex: 1 },
});
