import { StyleSheet } from 'react-native';
import { Press } from './Button';
import { Icon } from './Icon';
import { colours } from './theme';

/** `label` is read out by TalkBack. */
export function Tick({ label, on, onChange }: { label: string; on: boolean; onChange(on: boolean): void }) {
  return (
    <Press
      onPress={() => onChange(!on)} hitSlop={8} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked: on }}
      style={[styles.box, on ? styles.on : styles.off]}
    >
      {on && <Icon name="tick" size={22} colour="onRed" />}
    </Press>
  );
}

const styles = StyleSheet.create({
  box: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: colours.green },
  off: { borderWidth: 2, borderColor: colours.steel },
});
