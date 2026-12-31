// What shows before there is anything else to show.
import { ScrollView, StyleSheet, Text as NativeText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from './Button';
import { Text } from './Text';
import { MAX_SCALE, colours, fonts } from './theme';
import { WayOut } from './WayOut';

export function Start() {
  return (
    <View style={styles.screen}>
      <Text kind="title" size={42}>RepLog</Text>
    </View>
  );
}

export function Failure({ error, onRetry }: { error: unknown; onRetry(): void }) {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <ScrollView style={styles.background} contentContainerStyle={[styles.screen, { paddingTop: top + 24, paddingBottom: bottom + 24 }]}>
      <Text kind="title" size={42} style={styles.centre}>Something went wrong</Text>
      <NativeText style={styles.reason} maxFontSizeMultiplier={MAX_SCALE} selectable>
        {error instanceof Error ? error.message : String(error)}
      </NativeText>
      <Button kind="main" text="Try again" onPress={onRetry} />
      <WayOut />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  background: { flex: 1, backgroundColor: colours.background },
  screen: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 20, backgroundColor: colours.background },
  centre: { textAlign: 'center' },
  reason: { fontFamily: fonts.text, fontSize: 16, color: colours.quiet, textAlign: 'center' },
});
