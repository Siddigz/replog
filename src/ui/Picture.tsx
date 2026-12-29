import { Image, StyleSheet, View } from 'react-native';
import { Press } from './Button';
import { pictureOf } from './pictures';
import { colours } from './theme';

interface ThumbProps { exerciseId: string; width: number; height: number; colour?: 'background' | 'card'; onPress?(): void }

/** A small drawing of an exercise, in the position that says most. */
export function Thumb({ exerciseId, width, height, colour = 'background', onPress }: ThumbProps) {
  const style = [styles.thumb, { width, height, backgroundColor: colours[colour] }];
  const image = <Image source={pictureOf(exerciseId).list} resizeMode="contain" style={{ width: width - 4, height: height - 4 }} />;
  return onPress
    ? <Press onPress={onPress} accessibilityLabel="Show the exercise" style={style}>{image}</Press>
    : <View style={style}>{image}</View>;
}

/** The start and the end of an exercise, large, one above the other. Some have only one drawing. */
export function Picture({ exerciseId }: { exerciseId: string }) {
  const { start, end } = pictureOf(exerciseId);
  return (
    <View style={styles.pictures}>
      {[start, end].map((source, i) => source && (
        <View key={i} style={styles.large}><Image source={source} resizeMode="contain" style={styles.image} /></View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: { borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  pictures: { gap: 10 },
  large: { height: 286, padding: 18, borderRadius: 16, backgroundColor: colours.background },
  image: { flex: 1, width: '100%' },
});
