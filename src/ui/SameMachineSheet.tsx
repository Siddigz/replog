import { StyleSheet, View } from 'react-native';
import { sameTitle } from '../view/machines';
import type { SameQuestion } from '../view/machines';
import { Button } from './Button';
import { MachineCard } from './MachineCard';
import { Sheet } from './Sheet';
import { Text } from './Text';

interface SameMachineSheetProps {
  exerciseId: string;
  question: SameQuestion;
  open: boolean;
  failed: boolean;
  onAnswer(same: boolean): void;
  onClose(): void;
}

/** For a machine that so far is at another gym only, or one that is added with the name of another. */
export function SameMachineSheet({ exerciseId, question, open, failed, onAnswer, onClose }: SameMachineSheetProps) {
  return (
    <Sheet name="same machine" title={sameTitle(question)} open={open} onClose={onClose}>
      <MachineCard exerciseId={exerciseId} name={question.name} lines={question.last} />
      {failed && <Text style={styles.failed}>That was not saved. Try again.</Text>}
      <View style={styles.answers}>
        <Button kind="main" text="Different, or not sure" onPress={() => onAnswer(false)} />
        <Button kind="other" text="Same machine" onPress={() => onAnswer(true)} />
      </View>
      <Text colour="quiet">Different machines keep their own weights and records. You can join them later.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  failed: { marginTop: 14 },
  answers: { gap: 10, marginTop: 20, marginBottom: 14 },
});
