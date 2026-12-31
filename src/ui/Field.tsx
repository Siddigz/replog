import { useEffect, useRef } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import type { TextInputInstance } from 'react-native';
import { Text } from './Text';
import { MAX_SCALE, SELECTION, colours, fonts } from './theme';

interface FieldProps {
  label: string;
  value: string;
  onChange(text: string): void;
  /** In grey while it is empty. */
  placeholder?: string;
  /** Grows with the text, for a note. */
  multiline?: boolean;
  /** Opens the keyboard, on a sheet with nothing else to do first. */
  focus?: boolean;
  /** Letters and numbers that are no words, such as an address. The keyboard then corrects nothing. */
  code?: boolean;
  /** The check key on the keyboard. */
  onDone?(): void;
  /** When the keyboard goes to something else. */
  onLeave?(): void;
}

/** A box to type in, on a sheet. */
export function Field({ label, value, onChange, placeholder, multiline, focus, code, onDone, onLeave }: FieldProps) {
  const input = useRef<TextInputInstance>(null);
  // Android shows no keyboard for a field that gets the focus before its sheet has it.
  useEffect(() => {
    if (!focus) return;
    const timer = setTimeout(() => input.current?.focus(), 150);
    return () => clearTimeout(timer);
  }, [focus]);

  return (
    <View style={styles.field}>
      <Text size={15} colour="quiet">{label}</Text>
      <TextInput
        ref={input} value={value} onChangeText={onChange} accessibilityLabel={label} multiline={multiline}
        maxLength={multiline ? 2000 : 200} onSubmitEditing={onDone} onBlur={onLeave}
        {...code && { autoCapitalize: 'none', autoCorrect: false, spellCheck: false, autoComplete: 'off', keyboardType: 'url' }}
        placeholder={placeholder} placeholderTextColor={colours.quiet} selectionColor={SELECTION} cursorColor={colours.text}
        maxFontSizeMultiplier={MAX_SCALE} style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 5, marginBottom: 14 },
  input: {
    minHeight: 50, paddingHorizontal: 15, paddingVertical: 12, borderRadius: 12, backgroundColor: colours.background,
    fontFamily: fonts.text, fontSize: 17, color: colours.text, includeFontPadding: false,
  },
});
