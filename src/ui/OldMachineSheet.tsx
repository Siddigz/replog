import { StyleSheet, View } from 'react-native';
import type { OldMachine } from '../view/exercise';
import { Button, Press } from './Button';
import { Row } from './Card';
import { MachineCard } from './MachineCard';
import { Sheet } from './Sheet';
import { Text } from './Text';

interface OldMachineSheetProps {
  exerciseId: string;
  machines: OldMachine[];
  open: boolean;
  failed: boolean;
  /** Null for none of them. */
  onAnswer(id: string | null): void;
  onClose(): void;
}

/** After the first set on a machine: whether it is one from FitNotes. The set is saved already. */
export function OldMachineSheet({ exerciseId, machines, open, failed, onAnswer, onClose }: OldMachineSheetProps) {
  const [first] = machines;
  if (!first) return null;
  const single = machines.length === 1;
  return (
    <Sheet
      title={single ? `Is this your ${first.name} from FitNotes?` : 'Is this one of your machines from FitNotes?'}
      open={open} onClose={onClose}
    >
      {single ? <MachineCard exerciseId={exerciseId} name={first.name} lines={first.last} /> : (
        <View>
          {machines.map(({ id, name, last }) => (
            <Press key={id} onPress={() => onAnswer(id)}><Row title={name} detail={last.join(', ') || undefined} /></Press>
          ))}
        </View>
      )}
      {failed && <Text style={styles.failed}>That was not saved. Try again.</Text>}
      <View style={styles.answers}>
        {single && <Button kind="main" text="Yes" onPress={() => onAnswer(first.id)} />}
        <Button kind="other" text={single ? 'No' : 'None of these'} onPress={() => onAnswer(null)} />
      </View>
      <Text colour="quiet">Your set is saved. Yes adds it to your old sets on that machine.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  failed: { marginTop: 14 },
  answers: { gap: 10, marginTop: 20, marginBottom: 14 },
});
