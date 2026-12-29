import { useEffect, useRef, useState } from 'react';
import { Keyboard, StyleSheet, TextInput, View } from 'react-native';
import type { TextInputInstance } from 'react-native';
import { fitSize, formatNumber, parseNumber, stepBy } from '../view/numbers';
import { Press } from './Button';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import { Text } from './Text';
import { SELECTION, colours, fonts } from './theme';

interface StepperProps {
  label: string;
  /** Null shows a faint 0. */
  value: number | null;
  /** Shown after the label. Only lb and kg can have decimals. */
  unit?: string;
  step: number;
  min: number;
  onChange(value: number): void;
}

/** A large number with minus and plus. Tapping the number opens the number keyboard. */
export function Stepper({ label, value, unit, step, min, onChange }: StepperProps) {
  const input = useRef<TextInputInstance>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const before = useRef<number | null>(null);
  const [room, setRoom] = useState(0);
  const whole = unit !== 'lb' && unit !== 'kg';
  const shown = typed ?? (value === null ? '' : formatNumber(value));

  // Android's back button hides the keyboard but would leave the number half typed.
  useEffect(() => {
    const listener = Keyboard.addListener('keyboardDidHide', () => input.current?.blur());
    return () => listener.remove();
  }, []);

  const type = (text: string) => {
    setTyped(text);
    // Passed on with every key, so that a button pressed next to it already has the new number.
    onChange(parseNumber(text, { min, whole }) ?? before.current ?? min);
  };
  const press = (by: number) => {
    setTyped(null);
    Keyboard.dismiss();
    onChange(stepBy(value, by, min));
  };

  return (
    <View style={styles.box}>
      <Text kind="strong" colour="quiet" lines={1}>{unit ? `${label}, ${unit}` : label}</Text>
      <TextInput
        ref={input} value={shown} onChangeText={type} onFocus={() => { before.current = value; }} onBlur={() => setTyped(null)}
        onLayout={(event) => setRoom(event.nativeEvent.layout.width)} accessibilityLabel={unit ? `${label}, ${unit}` : label}
        keyboardType={whole ? 'number-pad' : 'decimal-pad'} selectTextOnFocus maxLength={7} allowFontScaling={false}
        placeholder="0" placeholderTextColor={colours.steel} selectionColor={SELECTION} cursorColor={colours.text}
        style={[styles.number, { fontSize: fitSize(shown, 68, room) }]}
      />
      <View style={styles.buttons}>
        <StepButton icon="minus" label={`${label}, less`} size={26} style={styles.large} onPress={() => press(-step)} />
        <StepButton icon="plus" label={`${label}, more`} size={26} style={styles.large} onPress={() => press(step)} />
      </View>
    </View>
  );
}

interface StepRowProps { title: string; value: string; onLess(): void; onMore(): void }

/** A line in a sheet with minus and plus, for a setting that is written out, such as "8 to 12". */
export function StepRow({ title, value, onLess, onMore }: StepRowProps) {
  return (
    <View style={styles.row}>
      <Text style={styles.title}>{title}</Text>
      <StepButton icon="minus" label={`${title}, less`} size={22} style={styles.small} onPress={onLess} />
      <Text kind="strong" size={18} lines={1} style={styles.value}>{value}</Text>
      <StepButton icon="plus" label={`${title}, more`} size={22} style={styles.small} onPress={onMore} />
    </View>
  );
}

interface StepButtonProps { icon: IconName; label: string; size: number; style: object; onPress(): void }

function StepButton({ icon, label, size, style, onPress }: StepButtonProps) {
  return <Press onPress={onPress} accessibilityLabel={label} style={[styles.button, style]}><Icon name={icon} size={size} /></Press>;
}

const styles = StyleSheet.create({
  box: { flex: 1, alignItems: 'center', padding: 9, borderRadius: 18, backgroundColor: colours.card },
  // The empty space above and below the digits is part of the letters, so it is taken back.
  number: {
    alignSelf: 'stretch', height: 82, marginTop: -12, marginBottom: -8, padding: 0, textAlign: 'center',
    fontFamily: fonts.title, color: colours.text, includeFontPadding: false,
  },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 6 },
  button: { alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colours.button },
  large: { flex: 1, height: 54 },
  small: { width: 48, height: 48 },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 7, borderTopWidth: 1.5, borderTopColor: colours.line },
  title: { flex: 1 },
  value: { minWidth: 62, textAlign: 'center' },
});
