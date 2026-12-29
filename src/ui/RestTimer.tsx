import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { beep } from '../device/beep';
import { restLeft } from '../view/exercise';
import type { Rest } from '../view/exercise';
import { useApp } from './app';
import { Text } from './Text';

const TICK_MS = 250;
// Coming back to the app later than this after the end, there is nothing left to tell.
const LATE_MS = 2000;

/** The seconds of rest left after the last set. Nothing shows when it is over. */
export function RestTimer({ rest: { at, seconds } }: { rest: Rest }) {
  const app = useApp();
  const [left, setLeft] = useState(() => restLeft({ at, seconds }, app.now()));

  useEffect(() => {
    const isOver = () => {
      const next = restLeft({ at, seconds }, app.now());
      setLeft(next);
      return next === 0;
    };
    if (isOver()) return;
    const timer = setInterval(() => {
      if (!isOver()) return;
      clearInterval(timer);
      if (app.now() - at - seconds * 1000 < LATE_MS) beep();
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [app, at, seconds]);

  if (left === 0) return null;
  return (
    <View accessible accessibilityRole="timer" accessibilityLabel={`Rest time left, ${left} seconds`} style={styles.rest}>
      <Text kind="title" size={32} lines={1}>{left} s</Text>
    </View>
  );
}

const styles = StyleSheet.create({ rest: { alignItems: 'center', paddingBottom: 10 } });
