import { StyleSheet } from 'react-native';
import { backupRow } from '../view/backupText';
import { useApp } from './app';
import { useBackup } from './backup';
import { Press } from './Button';
import { Row } from './Card';
import { useGo } from './go';
import { Icon } from './Icon';
import { Text } from './Text';

/** The row for Settings. */
export function BackupRow() {
  const app = useApp();
  const go = useGo();
  const { value: state, error } = useBackup();
  const shown = error ? { value: 'Could not be read' } : state && backupRow(state, app.now(), app.timeZone);
  return <Row title="Online backup" {...shown} onPress={() => { void go('/backup'); }} />;
}

/** For the first screen: only there when a change has waited for a week. */
export function BackupLine() {
  const go = useGo();
  const { value: state } = useBackup();
  if (!state?.warn) return null;
  return (
    <Press onPress={() => { void go('/backup'); }} style={styles.line}>
      <Text colour="quiet">Not backed up online for a week</Text>
      <Icon name="forward" size={16} colour="quiet" />
    </Press>
  );
}

const styles = StyleSheet.create({
  line: { minHeight: 48, marginVertical: -12, flexDirection: 'row', alignItems: 'center', gap: 6 },
});
