import { View } from 'react-native';
import type { Focus } from '../core/groups';
import { Press } from './Button';
import { Row } from './Card';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

/** Those that have no button of their own. */
export const MORE_DAYS: { focus: Focus; text: string }[] = [
  { focus: 'upper', text: 'Upper' }, { focus: 'arms', text: 'Arms' }, { focus: 'core', text: 'Core' }, { focus: 'full', text: 'Full body' },
];

interface DayTypeSheetProps { open: boolean; chosen: Focus | null; onChoose(focus: Focus): void; onClose(): void }

export function DayTypeSheet({ open, chosen, onChoose, onClose }: DayTypeSheetProps) {
  return (
    <Sheet name="day type" title="Today’s focus" open={open} onClose={onClose}>
      <View>
        {MORE_DAYS.map(({ focus, text }) => (
          <Press key={focus} onPress={() => onChoose(focus)} accessibilityState={{ selected: focus === chosen }}>
            <Row title={text} right={focus === chosen && <Icon name="tick" />} />
          </Press>
        ))}
      </View>
    </Sheet>
  );
}
