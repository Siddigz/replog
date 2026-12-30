import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Header } from '../../ui/Header';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { colours } from '../../ui/theme';
import { libraryAt } from '../../view/openSource';

/** The licence of one library. */
export default function Licence() {
  const router = useRouter();
  const { row } = useLocalSearchParams<{ row: string }>();
  const library = useMemo(() => libraryAt(row), [row]);
  return (
    <Screen
      rows={{
        data: library?.parts ?? [],
        stickyHeaderIndices: [0],
        keyExtractor: (_, i) => String(i),
        renderItem: ({ item }) => <Text size={15} style={styles.part}>{item}</Text>,
      }}
    >
      {/* It stays, so that the way back is in reach at the end of a long text. */}
      <View style={styles.header}>
        <Header title={library?.name ?? 'Open source licences'} onBack={() => router.back()} />
        <Text colour="quiet">{library?.licence ?? 'This licence is not in the list.'}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: 4, paddingBottom: 6, backgroundColor: colours.background },
  part: { marginTop: 12 },
});
