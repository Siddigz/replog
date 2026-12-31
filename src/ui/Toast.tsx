import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { note } from '../device/trace';
import { Press } from './Button';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import { Text } from './Text';
import { screens, underMessage } from './still';
import { EDGE, colours } from './theme';

export interface Message { text: string; icon?: IconName; onUndo?(): void }

const SHOWN_MS = 5000;

/**
 * A short message at the top of a screen, where it never covers the main button. It goes away by itself, or with a tap
 * when it has no Undo, since it covers the buttons at the top.
 * Each new `message` object starts the time again. Put it after the Screen, not inside it.
 */
export function Toast({ message, onDone }: { message: Message | null; onDone(): void }) {
  const { top } = useSafeAreaInsets();
  const [shown] = useState(() => new Animated.Value(0));
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });

  useEffect(() => {
    if (!message) return;
    note({ what: 'message', step: 'shown' });
    AccessibilityInfo.announceForAccessibility(message.text);
    shown.setValue(0);
    Animated.timing(shown, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    const timer = setTimeout(() => done.current(), SHOWN_MS);
    return () => {
      clearTimeout(timer);
      note({ what: 'message', step: 'gone' });
      underMessage.hold();
    };
  }, [message, shown]);

  if (!message) return null;
  const undo = () => {
    message.onUndo?.();
    onDone();
  };
  const hide = () => {
    note({ what: 'press', on: 'message', step: 'taken' });
    // The second tap of a double one would press what was under it, such as Back.
    screens.hold();
    onDone();
  };
  return (
    <Animated.View
      onStartShouldSetResponder={() => !message.onUndo} onResponderRelease={hide} style={[styles.toast, { top: top + 8, opacity: shown }]}
    >
      {message.icon && <Icon name={message.icon} size={22} colour="gold" />}
      <Text lines={2} style={styles.text}>{message.text}</Text>
      {message.onUndo && <Press name="undo" onPress={undo} style={styles.undo}><Text kind="strong" colour="gold">Undo</Text></Press>}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute', left: EDGE, right: EDGE, minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingLeft: 16, borderRadius: 14, backgroundColor: colours.button,
  },
  text: { flex: 1, paddingVertical: 8, paddingRight: 16 },
  undo: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
});
