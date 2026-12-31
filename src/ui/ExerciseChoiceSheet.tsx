import { View } from 'react-native';
import type { Of } from '../view/machines';
import type { ExerciseChoice } from '../view/stats';
import { Press } from './Button';
import { Row } from './Card';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

interface ExerciseChoiceSheetProps {
  exercises: ExerciseChoice[];
  chosen: Of | null;
  open: boolean;
  onChoose(exercise: Of): void;
  onClose(): void;
}

/** Whose progress to show. */
export function ExerciseChoiceSheet({ exercises, chosen, open, onChoose, onClose }: ExerciseChoiceSheetProps) {
  return (
    <Sheet name="exercise choice" title="Which exercise?" subtitle="What you did last comes first" open={open} onClose={onClose}>
      <View>
        {exercises.map(({ exerciseId, machineId, title, detail }) => {
          const selected = exerciseId === chosen?.exerciseId && machineId === chosen.machineId;
          return (
            <Press key={`${exerciseId} ${machineId}`} onPress={() => onChoose({ exerciseId, machineId })} accessibilityState={{ selected }}>
              <Row title={title} detail={detail} right={selected && <Icon name="tick" />} />
            </Press>
          );
        })}
      </View>
    </Sheet>
  );
}
