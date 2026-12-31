import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Dimensions, Easing, PanResponder, StyleSheet, View } from 'react-native';
import { isGoing, sideways } from '../view/swipes';

/** The space below each row, which closes with it. */
export const ROW_GAP = 8;

const OUT_MS = 140;
const CLOSE_MS = 220;
/** A finger that rested this long before it was lifted was not quick. */
const RESTED_MS = 80;

interface NextRowProps {
  /** Its place closes, and `onClosed` comes at the end. */
  isClosing: boolean;
  /** It comes in for one that was swiped away. */
  isEntering: boolean;
  isStill: boolean;
  onSwipe(): void;
  onClosed(): void;
  /** `held` goes with a long press, after which the same finger no longer swipes. */
  children(held: () => void): ReactNode;
}

/** A row that a sideways swipe takes away. */
export function NextRow({ isClosing, isEntering, isStill, onSwipe, onClosed, children }: NextRowProps) {
  const [x] = useState(() => new Animated.Value(0));
  const [isOpening, setOpening] = useState(isEntering);
  /** From 0, closed, to 1. */
  const [open] = useState(() => new Animated.Value(isEntering ? 0 : 1));
  const [height] = useState(() => new Animated.Value(0));
  const finger = useRef({ x: 0, downAt: 0, isHeld: false, isIgnored: false, isGone: false, movedAt: 0, speed: 0, side: 1 });
  const latest = useRef({ isStill, onSwipe, onClosed });
  useEffect(() => { latest.current = { isStill, onSwipe, onClosed }; });

  const [pan] = useState(() => {
    const comeBack = () => {
      if (latest.current.isStill) x.setValue(0);
      else Animated.timing(x, { toValue: 0, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    };
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: ({ nativeEvent }, { numberActiveTouches }) => {
        if (numberActiveTouches <= 1) Object.assign(finger.current, { x: nativeEvent.pageX, downAt: Date.now(), isHeld: false });
        return false;
      },
      onMoveShouldSetPanResponder: (_, { dx, dy, numberActiveTouches }) => {
        if (finger.current.isHeld) return false;
        const kind = sideways({ x: finger.current.x, screen: Dimensions.get('window').width, dx, dy, touches: numberActiveTouches });
        // One on its way out is taken as well, or the finger would open the exercise.
        finger.current.isIgnored = kind === 'edge' || finger.current.isGone;
        return kind !== null;
      },
      // The list does not scroll with the same finger.
      onPanResponderTerminationRequest: () => false,
      // A very quick one can be over after this, with no move to go by.
      onPanResponderGrant: ({ nativeEvent }) => {
        const { x: from, downAt } = finger.current;
        const now = Date.now();
        Object.assign(finger.current, { movedAt: now, speed: (nativeEvent.pageX - from) / Math.max(1, now - downAt) });
      },
      // With a second finger it is no swipe any more.
      onPanResponderStart: (_, { numberActiveTouches }) => {
        if (numberActiveTouches <= 1 || finger.current.isIgnored) return;
        finger.current.isIgnored = true;
        comeBack();
      },
      onPanResponderMove: (_, { dx, vx }) => {
        if (finger.current.isIgnored) return;
        Object.assign(finger.current, { movedAt: Date.now(), speed: vx });
        x.setValue(dx);
      },
      onPanResponderRelease: ({ nativeEvent }) => {
        if (finger.current.isIgnored) return;
        // From where the finger went down, which is a little before the card began to follow it.
        const dx = nativeEvent.pageX - finger.current.x;
        const speed = Date.now() - finger.current.movedAt > RESTED_MS ? 0 : finger.current.speed;
        if (!isGoing({ dx, speed, width: Dimensions.get('window').width })) return comeBack();
        finger.current.side = Math.sign(dx);
        // From here on, so that a second quick swipe cannot stop it on its way out.
        finger.current.isGone = true;
        latest.current.onSwipe();
      },
      onPanResponderTerminate: () => { if (!finger.current.isIgnored) comeBack(); },
    });
  });

  useEffect(() => {
    if (!isEntering) return;
    const coming = Animated.timing(open, { toValue: 1, delay: OUT_MS, duration: CLOSE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    coming.start(({ finished }) => { if (finished) setOpening(false); });
    return () => coming.stop();
    // Only when it comes in.
  }, []);

  useEffect(() => {
    if (!isClosing) return;
    finger.current.isGone = true;
    let isOver = false;
    const going = Animated.sequence([
      Animated.timing(x, { toValue: finger.current.side * Dimensions.get('window').width, duration: OUT_MS, easing: Easing.linear, useNativeDriver: true }),
      Animated.timing(open, { toValue: 0, duration: CLOSE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
    ]);
    // Also when something stopped it, or the row would stay there and take no taps.
    going.start(() => { if (!isOver) latest.current.onClosed(); });
    return () => {
      isOver = true;
      going.stop();
      // It was brought back before it had gone, or is no longer suggested.
      latest.current.onClosed();
      finger.current.isGone = false;
      x.setValue(0);
      open.setValue(1);
      setOpening(false);
    };
  }, [isClosing, open, x]);

  const isMoving = isClosing || isOpening;
  return (
    <Animated.View
      pointerEvents={isClosing ? 'none' : 'auto'} importantForAccessibility={isClosing ? 'no-hide-descendants' : 'auto'}
      style={[isMoving && { height: Animated.multiply(open, height) }, isOpening && [styles.clipped, { opacity: open }]]}
    >
      <View style={[styles.row, isMoving && styles.free]} onLayout={({ nativeEvent }) => height.setValue(nativeEvent.layout.height)}>
        <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }] }}>
          {children(() => { finger.current.isHeld = true; })}
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { paddingBottom: ROW_GAP },
  // Or it would be squeezed into the height, and measured like that.
  free: { position: 'absolute', top: 0, left: 0, right: 0 },
  clipped: { overflow: 'hidden' },
});
