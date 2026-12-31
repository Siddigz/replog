import { View } from 'react-native';
import type { MachineOption } from '../view/machines';
import { Press } from './Button';
import { Row } from './Card';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

interface MachinePickerProps {
  exercise: string;
  machines: MachineOption[];
  chosen: string | null;
  open: boolean;
  onPick(id: string): void;
  onClose(): void;
}

export function MachinePicker({ exercise, machines, chosen, open, onPick, onClose }: MachinePickerProps) {
  return (
    <Sheet name="which machine" title="Which machine?" subtitle={exercise} open={open} onClose={onClose}>
      <View>
        {machines.map(({ id, name, detail }) => (
          <Press key={id} onPress={() => onPick(id)} accessibilityState={{ selected: id === chosen }}>
            <Row title={name} detail={detail ?? undefined} right={id === chosen && <Icon name="tick" />} />
          </Press>
        ))}
      </View>
    </Sheet>
  );
}
