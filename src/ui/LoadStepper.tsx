import { StyleSheet, View } from 'react-native';
import type { Unit } from '../core/types';
import { signed } from '../view/help';
import type { Side } from '../view/help';
import { Choice, GAP } from './Choices';
import { Stepper } from './Stepper';

interface LoadStepperProps {
  side: Side;
  /** Below 0 for help. */
  weight: number;
  unit: Unit;
  step: number;
  /** Where minus stops for added weight. */
  start: number;
  onSide(side: Side): void;
  onChange(weight: number): void;
}

/** The weight of an exercise done with a belt or on the assisted machine. The number itself is never below 0. */
export function LoadStepper({ side, weight, unit, step, start, onSide, onChange }: LoadStepperProps) {
  const button = (key: Side, text: string, label: string) => (
    <Choice
      text={text} label={label} isChosen={key === side} columns={2} colour="button"
      onPress={() => { if (key !== side) onSide(key); }}
    />
  );
  return (
    <Stepper
      label={side === 'help' ? 'Help' : 'Added'} caption={weight === 0 ? 'Body weight' : undefined}
      unit={unit} value={Math.abs(weight)} step={step} min={0} start={side === 'help' ? 0 : start}
      onChange={(value) => onChange(signed(side, value ?? 0))}
    >
      <View style={styles.sides}>
        {button('added', 'Added', 'Added weight')}
        {button('help', 'Help', 'Help from the machine')}
      </View>
    </Stepper>
  );
}

const styles = StyleSheet.create({
  sides: { alignSelf: 'stretch', flexDirection: 'row', marginHorizontal: -GAP / 2, marginTop: -GAP / 2 },
});
