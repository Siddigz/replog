import { StyleSheet, Text as NativeText, View } from 'react-native';
import { copyFingerprint, fingerprint, shareFingerprint } from '../device/backup';
import { Button } from './Button';
import { MAX_SCALE, colours } from './theme';

/** The fingerprint of a key, for the script on the computer. */
export function Fingerprint({ of, onMessage }: { of: string; onMessage(text: string): void }) {
  const text = fingerprint(of);
  return (
    <View style={styles.parts}>
      <Code>{text}</Code>
      <View style={styles.pair}>
        <Button kind="other" text="Share" style={styles.half} onPress={() => { shareFingerprint(text).catch(() => onMessage('That did not work. Try again.')); }} />
        <Button
          kind="other" text="Copy" style={styles.half}
          onPress={() => {
            copyFingerprint(text);
            onMessage('Fingerprint copied');
          }}
        />
      </View>
    </View>
  );
}

/** Letters and numbers to compare or copy. */
export const Code = ({ children }: { children: string }) => (
  <NativeText selectable maxFontSizeMultiplier={MAX_SCALE} style={styles.code}>{children}</NativeText>
);

const styles = StyleSheet.create({
  parts: { gap: 12 },
  pair: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
  code: { fontFamily: 'monospace', fontSize: 14, lineHeight: 21, color: colours.quiet },
});
