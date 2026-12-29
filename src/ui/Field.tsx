import { StyleSheet, TextInput, View } from 'react-native';
import { Text } from './Text';
import { MAX_SCALE, SELECTION, colours, fonts } from './theme';

interface FieldProps {
  label: string;
  value: string;
  onChange(text: string): void;
  placeholder?: string;
  /** Grows with the text, for a note. */
  multiline?: boolean;
}

/** A box to type in, on a sheet. */
export function Field({ label, value, onChange, placeholder, multiline }: FieldProps) {
  return (
    <View style={styles.field}>
      <Text size={15} colour="quiet">{label}</Text>
      <TextInput
        value={value} onChangeText={onChange} accessibilityLabel={label} multiline={multiline} maxLength={multiline ? 2000 : 200}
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
