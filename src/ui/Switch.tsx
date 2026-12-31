import { useEffect, useState } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { Press } from './Button';
import { colours } from './theme';

/** `label` is read out by TalkBack. The text beside the switch belongs to the screen. */
export function Switch({ label, on, onChange }: { label: string; on: boolean; onChange(on: boolean): void }) {
  const [place] = useState(() => new Animated.Value(on ? 20 : 0));
  useEffect(() => {
    Animated.timing(place, { toValue: on ? 20 : 0, duration: 120, useNativeDriver: true }).start();
  }, [on, place]);

  return (
    <Press
      name="switch" onPress={() => onChange(!on)} hitSlop={10} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on }}
      style={[styles.track, { backgroundColor: on ? colours.green : colours.button }]}
    >
      <Animated.View style={[styles.knob, { transform: [{ translateX: place }] }]} />
    </Press>
  );
}

const styles = StyleSheet.create({
  track: { width: 48, height: 28, borderRadius: 14, padding: 3 },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: colours.text },
});
