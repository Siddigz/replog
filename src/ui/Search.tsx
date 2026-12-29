import { StyleSheet, TextInput, View } from 'react-native';
import { Icon } from './Icon';
import { MAX_SCALE, SELECTION, colours, fonts } from './theme';

/** Fills the width it is given. */
export function Search({ value, onChange, placeholder }: { value: string; onChange(text: string): void; placeholder: string }) {
  return (
    <View style={styles.box}>
      <Icon name="search" size={22} colour="quiet" />
      <TextInput
        value={value} onChangeText={onChange} placeholder={placeholder} accessibilityLabel={placeholder}
        placeholderTextColor={colours.quiet} selectionColor={SELECTION} cursorColor={colours.text}
        autoCorrect={false} returnKeyType="search" maxLength={200} maxFontSizeMultiplier={MAX_SCALE} style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexGrow: 1, flexShrink: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, borderRadius: 14,
    borderWidth: 2, borderColor: colours.line,
  },
  input: {
    flex: 1, alignSelf: 'stretch', paddingVertical: 0, paddingLeft: 0, paddingRight: 16, fontFamily: fonts.text, fontSize: 16,
    color: colours.text, includeFontPadding: false,
  },
});
