import { StyleSheet, Text as NativeText, View } from 'react-native';
import { copyFingerprint, fingerprint, shareFingerprint } from '../device/backup';
import { Button } from './Button';
import { MAX_SCALE, colours } from './theme';

/** To send the fingerprint of a key to the computer. It is not shown, since nobody types it. */
export function Fingerprint({ of, onMessage }: { of: string; onMessage(text: string): void }) {
  const text = fingerprint(of);
  return (
    <View style={styles.pair}>
      <Button
        kind="other" text="Share" label="Share the fingerprint" style={styles.half}
        onPress={() => { shareFingerprint(text).catch(() => onMessage('That did not work. Try again.')); }}
      />
      <Button
        kind="other" text="Copy" label="Copy the fingerprint" style={styles.half}
        onPress={() => {
          copyFingerprint(text);
          onMessage('Fingerprint copied');
        }}
      />
    </View>
  );
}

/** Letters and numbers to type on another phone. Not to be selected, since Android would then show a copied key on screen. */
export const Code = ({ children }: { children: string }) => (
  <NativeText maxFontSizeMultiplier={MAX_SCALE} style={styles.code}>{children}</NativeText>
);

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
  code: { fontFamily: 'monospace', fontSize: 14, lineHeight: 21, color: colours.quiet },
});
