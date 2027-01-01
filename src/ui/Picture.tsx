import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import type { Kind } from '../core/types';
import { useApp } from './app';
import { Press } from './Button';
import { useLive } from './live';
import { hasPicture, pictureOf } from './pictures';
import { colours } from './theme';

// Library exercises whose picture is only the equipment, for exercises that the owner added.
const EQUIPMENT: Record<Kind, string> = {
  barbell: 'Palms-Up_Barbell_Wrist_Curl_Over_A_Bench', dumbbell: 'Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench',
  machine: 'Knee_Hip_Raise_On_Parallel_Bars', cable: 'Standing_Cable_Wood_Chop', bodyweight: 'Natural_Glute_Ham_Raise',
  other: 'One-Arm_Kettlebell_Swings',
};

/** Gives the exercise whose picture stands for one that the owner added, null until it is known. */
function Own({ exerciseId, children }: { exerciseId: string; children(pictured: string | null): ReactNode }) {
  const { store } = useApp();
  const { value } = useLive(async () => (await store.get<{ kind: Kind }>('exercises', exerciseId))?.kind ?? 'other', exerciseId);
  return children(value && EQUIPMENT[value]);
}

interface ThumbProps {
  exerciseId: string; width: number; height: number; colour?: 'background' | 'card';
  onPress?(): void;
  /** Read out by TalkBack, where there are several to press. */
  label?: string;
}

/** A small drawing of the part of an exercise that says most. On a screen of its own (`card`) it has space around it. */
export function Thumb({ exerciseId, ...props }: ThumbProps) {
  if (hasPicture(exerciseId)) return <Drawing exerciseId={exerciseId} {...props} />;
  return <Own exerciseId={exerciseId}>{(pictured) => <Drawing exerciseId={pictured} {...props} />}</Own>;
}

/** The equipment of a kind, for an exercise that is not added yet. */
export const KindThumb = ({ kind, ...props }: Omit<ThumbProps, 'exerciseId'> & { kind: Kind }) =>
  <Drawing exerciseId={EQUIPMENT[kind]} {...props} />;

function Drawing(
  { exerciseId, width, height, colour = 'background', onPress, label = 'Show the exercise' }: Omit<ThumbProps, 'exerciseId'> & { exerciseId: string | null },
) {
  const style = [styles.thumb, { width, height, backgroundColor: colours[colour] }];
  const space = colour === 'card' ? 18 : 6;
  const image = exerciseId && <Image source={pictureOf(exerciseId).list} resizeMode="contain" style={{ width: width - space, height: height - space }} />;
  return onPress
    ? <Press onPress={onPress} accessibilityLabel={label} style={style}>{image}</Press>
    : <View style={style}>{image}</View>;
}

/** The start and the end of an exercise, large, one above the other. Some have only one drawing. */
export function Picture({ exerciseId }: { exerciseId: string }) {
  if (hasPicture(exerciseId)) return <Drawings exerciseId={exerciseId} />;
  return <Own exerciseId={exerciseId}>{(pictured) => pictured && <Drawings exerciseId={pictured} />}</Own>;
}

/** The same of a kind, for an exercise that is not added yet. */
export const KindPicture = ({ kind }: { kind: Kind }) => <Drawings exerciseId={EQUIPMENT[kind]} />;

function Drawings({ exerciseId }: { exerciseId: string }) {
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
