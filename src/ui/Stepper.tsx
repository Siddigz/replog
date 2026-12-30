import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Keyboard, StyleSheet, TextInput, View } from 'react-native';
import type { TextInputInstance } from 'react-native';
import { followValue, leave, show, startEntry, typeText } from '../view/entry';
import { fitSize, stepBy } from '../view/numbers';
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
  min: 0 | 1;
  /** Where an empty number starts, such as the weight with no plates on. */
  start?: number;
  /** Null only while the value is null and what was typed is taken out again. Keep the new value at once. */
  onChange(value: number | null): void;
  /** Shown in place of the label, which is still read out. */
  caption?: string;
  /** A choice above the label. */
  children?: ReactNode;
}

/** A large number with minus and plus. Tapping the number opens the number keyboard. */
export function Stepper({ label, value, unit, step, min, start, onChange, caption, children }: StepperProps) {
  const input = useRef<TextInputInstance>(null);
  const [last, setEntry] = useState(() => startEntry(value));
  const [room, setRoom] = useState(0);
  const whole = unit !== 'lb' && unit !== 'kg';
  const entry = followValue(last, value);
  if (entry !== last) setEntry(entry);
  const shown = show(entry, value);

  // Android's back button hides the keyboard but would leave the number half typed.
  useEffect(() => {
    const listener = Keyboard.addListener('keyboardDidHide', () => input.current?.blur());
    return () => listener.remove();
  }, []);

  const type = (text: string) => {
    const next = typeText(entry, text, { min, whole });
    setEntry(next);
    // Passed on with every key, so that a button pressed next to it already has the new number.
    if (next.sent !== entry.sent) onChange(next.sent);
  };
  const press = (by: number) => {
    Keyboard.dismiss();
    const next = stepBy(value, by, min, start);
    setEntry(startEntry(next));
    onChange(next);
  };

  return (
    <View style={styles.box}>
      {children}
      <Text kind="strong" colour="quiet" lines={1}>{caption ?? (unit ? `${label}, ${unit}` : label)}</Text>
      <View style={styles.field}>
        <TextInput
          ref={input} value={shown} onChangeText={type} onBlur={() => setEntry(leave)}
          onLayout={(event) => setRoom(event.nativeEvent.layout.width)} accessibilityLabel={unit ? `${label}, ${unit}` : label}
          keyboardType={whole ? 'number-pad' : 'decimal-pad'} selectTextOnFocus maxLength={7} allowFontScaling={false}
          placeholder="0" placeholderTextColor={colours.steel} selectionColor={SELECTION} cursorColor={colours.text}
          style={[styles.number, { fontSize: fitSize(shown, 68, room) }]}
        />
      </View>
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
  box: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', padding: 9, borderRadius: 18, backgroundColor: colours.card },
  // Cuts off the empty space above and below the digits, or the colour of selected text would cover the label.
  field: { alignSelf: 'stretch', height: 62, overflow: 'hidden' },
  number: {
    height: 82, marginTop: -12, padding: 0, textAlign: 'center',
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
