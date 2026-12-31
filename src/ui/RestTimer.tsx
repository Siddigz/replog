import { StyleSheet, View } from 'react-native';
import { useRest } from './rest';
import { Text } from './Text';

/** The seconds of rest left. It keeps its place when there are none, so that nothing next to it moves. */
export function RestTimer() {
  const { left } = useRest();
  const isOver = left === 0;
  return (
    <View
      accessible={!isOver} accessibilityRole="timer" accessibilityLabel={`Rest time left, ${left} ${left === 1 ? 'second' : 'seconds'}`}
      importantForAccessibility={isOver ? 'no-hide-descendants' : 'yes'} style={[styles.rest, isOver && styles.over]}
    >
      <Text kind="title" size={32} lines={1}>{left} s</Text>
    </View>
  );
}

const styles = StyleSheet.create({ rest: { alignItems: 'center', paddingTop: 8, paddingBottom: 10 }, over: { opacity: 0 } });
