import { StyleSheet, View, useWindowDimensions } from 'react-native';
import type { ExerciseView } from '../view/exercise';
import { capital } from '../view/names';
import { Body } from './Body';
import { Press } from './Button';
import { Thumb } from './Picture';
import { Text } from './Text';
import { MAX_SCALE, colours } from './theme';

interface ExerciseAboutProps {
  exerciseId: string;
  view: Pick<ExerciseView, 'type' | 'muscles' | 'note'>;
  onNote(): void;
  onPicture(): void;
}

/** Under the title of an exercise: its muscles, the kind of machine, the note and a small picture. */
export function ExerciseAbout({ exerciseId, view: { type, muscles: { primary, secondary }, note }, onNote, onPicture }: ExerciseAboutProps) {
  // Larger text takes its room from the picture and the space around it, or a long word would break in two.
  const larger = Math.max(0, Math.min(useWindowDimensions().fontScale, MAX_SCALE) - 1);
  const bodyColours = Object.fromEntries([
    ...secondary.map((muscle) => [muscle, colours.gold]), ...primary.map((muscle) => [muscle, colours.muscle]),
  ]);
  return (
    <View style={[styles.about, { gap: 14 - larger * 20 }]}>
      <Body colours={bodyColours} height={100} />
      <View style={styles.words}>
        {type && <Text lines={3}>{type}</Text>}
        <Muscles names={primary} colour={colours.muscle} main />
        <Muscles names={secondary} colour={colours.gold} />
        {note && (
          <Press onPress={onNote} hitSlop={8} accessibilityHint="Opens the settings to change the note">
            <Text colour="quiet" lines={2}>{note}</Text>
          </Press>
        )}
      </View>
      <Thumb exerciseId={exerciseId} width={78 - larger * 25} height={92} colour="card" onPress={onPicture} />
    </View>
  );
}

function Muscles({ names, colour, main = false }: { names: string[]; colour: string; main?: boolean }) {
  if (names.length === 0) return null;
  return (
    <View style={styles.muscles}>
      <View style={[styles.dot, { backgroundColor: colour }]} />
      <Text kind={main ? 'strong' : 'text'} lines={2} style={styles.names}>{capital(names.join(', '))}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  about: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 8, marginBottom: 12 },
  words: { flex: 1, gap: 2 },
  muscles: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  names: { flex: 1 },
});
