// What shows before there is anything else to show.
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

export function Start() {
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>RepLog</Text>
    </View>
  );
}

export function Failure({ error, onRetry }: { error: unknown; onRetry(): void }) {
  return (
    <ScrollView style={styles.background} contentContainerStyle={styles.screen}>
      <Text style={styles.title}>Something went wrong</Text>
      <Text style={styles.reason} selectable>{error instanceof Error ? error.message : String(error)}</Text>
      <Pressable style={styles.button} accessibilityRole="button" onPress={onRetry}>
        <Text style={styles.buttonText}>Try again</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  background: { flex: 1, backgroundColor: '#1B2027' },
  screen: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 20, backgroundColor: '#1B2027' },
  title: { fontFamily: 'BarlowCondensed-Bold', fontSize: 42, color: '#E3E7EB', textAlign: 'center' },
  reason: { fontFamily: 'Barlow-Medium', fontSize: 16, color: '#A3AEB9', textAlign: 'center' },
  button: {
    minHeight: 54, justifyContent: 'center', paddingHorizontal: 28, paddingVertical: 10, borderRadius: 14,
    backgroundColor: '#B4433F',
  },
  buttonText: { fontFamily: 'Barlow-SemiBold', fontSize: 18, color: '#FBF0EE' },
});
