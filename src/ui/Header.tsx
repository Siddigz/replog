import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Press } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';

/** The top of a screen. `children` are its round buttons, at the right. */
export function Header({ title, onBack, children }: { title: string; onBack(): void; children?: ReactNode }) {
  return (
    <View style={styles.header}>
      <Press onPress={onBack} accessibilityLabel="Back" style={styles.back}><Icon name="back" size={28} /></Press>
      <View accessible accessibilityRole="header" style={styles.title}><Text kind="title" size={38} lines={1}>{title}</Text></View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 },
  // The arrow is close to the edge, and the area to press is larger.
  back: { width: 48, height: 48, marginLeft: -18, marginRight: -10, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1 },
});
