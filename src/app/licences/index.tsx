import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Row } from '../../ui/Card';
import { useGo } from '../../ui/go';
import { Header } from '../../ui/Header';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { colours } from '../../ui/theme';
import { libraries } from '../../view/openSource';

/** Everything that RepLog is made with, by name. */
export default function Licences() {
  const router = useRouter();
  const go = useGo();
  return (
    <Screen
      rows={{
        data: libraries,
        keyExtractor: (_, i) => String(i),
        renderItem: ({ item, index }) => (
          <View style={[styles.row, index === 0 && styles.first, index === libraries.length - 1 && styles.last]}>
            <View style={index === 0 && styles.hideLine}>
              <Row title={item.name} detail={item.licence} onPress={() => { void go({ pathname: '/licences/[row]', params: { row: String(index) } }); }} />
            </View>
          </View>
        ),
      }}
    >
      <Header title="Open source licences" onBack={() => router.back()} />
      <Text colour="quiet" style={styles.about}>RepLog is made with the work of many others. Tap a name to read its licence.</Text>
    </Screen>
  );
}

// The rows are one card, as in Settings, but drawn only when they are near what is in sight.
const styles = StyleSheet.create({
  about: { marginTop: 10, marginBottom: 16 },
  row: { backgroundColor: colours.card, paddingHorizontal: 15 },
  first: { borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: 'hidden' },
  // Each row draws the line above itself.
  hideLine: { marginTop: -1.5 },
  last: { borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
});
