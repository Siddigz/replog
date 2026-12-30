import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { Header } from '../../ui/Header';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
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
        keyExtractor: (_, i) => String(i),
        renderItem: ({ item }) => <Text size={15} style={styles.part}>{item}</Text>,
      }}
    >
      <Header title={library?.name ?? 'Open source licences'} onBack={() => router.back()} />
      <Text colour="quiet" style={styles.part}>{library?.licence ?? 'This licence is not in the list.'}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({ part: { marginTop: 12 } });
