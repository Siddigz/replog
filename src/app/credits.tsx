import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Row, RowCard } from '../ui/Card';
import { useGo } from '../ui/go';
import { Header } from '../ui/Header';
import { Screen } from '../ui/Screen';
import { Heading, Text } from '../ui/Text';
import { OFL } from '../view/licences';

/** What RepLog is made with, and the licences that have to come along. */
export default function Credits() {
  const router = useRouter();
  const go = useGo();
  return (
    <Screen>
      <Header title="Credits" onBack={() => router.back()} />
      <View style={styles.part}>
        <RowCard><Row title="Open source licences" onPress={() => { void go('/licences'); }} /></RowCard>
      </View>
      <View style={styles.part}>
        <Heading>Exercise pictures</Heading>
        <Text>
          The drawings of people are by Everkinetic (github.com/everkinetic/data), shared under the Creative Commons
          Attribution-ShareAlike 4.0 licence (creativecommons.org/licenses/by-sa/4.0).
        </Text>
        <Text>
          They were changed: recoloured for dark screens, with the main muscle in red, and trimmed. The pictures of
          equipment were drawn for RepLog. All of them are shared under the same licence.
        </Text>
      </View>
      <View style={styles.part}>
        <Heading>Exercises</Heading>
        <Text>The list comes from free-exercise-db (github.com/yuhonas/free-exercise-db), which is in the public domain.</Text>
      </View>
      <View style={styles.part}>
        <Heading>Letters</Heading>
        <Text>The typeface is Barlow (github.com/jpt/barlow), under the SIL Open Font License:</Text>
        <Text size={13} colour="quiet">{OFL.trim()}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ part: { gap: 10, marginTop: 24 } });
