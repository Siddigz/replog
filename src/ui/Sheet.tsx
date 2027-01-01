import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { FlatListProps, ScrollViewInstance, ScrollViewProps, TextLayoutEvent } from 'react-native';
import { Animated, Easing, FlatList, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { note, noteWindows } from '../device/trace';
import { createSheets } from '../view/sheets';
import type { SheetName } from '../view/trace';
import { IconButton, Press } from './Button';
import { Icon } from './Icon';
import { useLostTaps } from './lostTaps';
import { useNavigationBar } from './navigationBar';
import { screens, useStill } from './still';
import { Text } from './Text';
import { EDGE, SHADE, colours } from './theme';

/** Those that are open. They cover every screen, so they close before one opens from outside them. */
export const sheets = createSheets();

interface SheetProps<Item> {
  /** For the log of what happened last, which must not have the title: that can be the name of an exercise. */
  name: SheetName;
  title: string; subtitle?: string;
  /** Puts a pencil beside the title, which changes it. */
  onRename?(): void;
  open: boolean; onClose(): void; children?: ReactNode;
  /** What the back button of the phone does instead of closing, on a page that came from another one. */
  onBack?(): void;
  /** For one that shows several pages in turn. Each starts at its top, or where it was left while the sheet is open. */
  page?: string;
  /** In place of the children: a long list, of which only what is near to sight is drawn. */
  rows?: Pick<FlatListProps<Item>, 'data' | 'renderItem' | 'keyExtractor' | 'initialNumToRender'>;
  /** Stays below what scrolls. */
  footer?: ReactNode;
  /** Scrolls down when it becomes true, for when only the button at the end is left to press. */
  atEnd?: boolean;
  /** Scrolls up when it becomes true, for when something at the top has to be seen. */
  atStart?: boolean;
}

type ScrollEvent = Parameters<NonNullable<ScrollViewProps['onScroll']>>[0];

/** Comes up over a screen. It closes with X, a tap outside and the back button, unless that goes back a page. */
export function Sheet<Item = never>({ name, title, subtitle, onRename, open, onClose, onBack, children, page, rows, footer, atEnd = false, atStart = false }: SheetProps<Item>) {
  const { top, bottom } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const { buttons, space } = useNavigationBar();
  const [below] = useState(() => new Animated.Value(0));
  // React Native makes the window of a Modal ahead of time. When the Modal is taken away again before it was put on
  // screen, that window stays, unseen, and catches every tap. So a sheet that is opened and closed at once gets none.
  const [isSure, setSure] = useState(false);
  useEffect(() => setSure(open), [open]);
  const isShown = open && isSure;
  // The second tap of a double one must not close the sheet that the first one opened, or answer it.
  const still = useStill();
  const taps = useLostTaps();
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    if (!atEnd) return;
    // After what was chosen has taken its place, and the keyboard has gone.
    const timer = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 300);
    return () => clearTimeout(timer);
  }, [atEnd]);
  const offsets = useRef(new Map<string, number>());
  useEffect(() => offsets.current.clear(), [open]);
  // The same for as long as the page shows, since a new one would scroll there again.
  const paged = useMemo(() => (page === undefined ? {} : {
    contentOffset: { x: 0, y: offsets.current.get(page) ?? 0 }, scrollEventThrottle: 16,
    onScroll: ({ nativeEvent }: ScrollEvent) => { offsets.current.set(page, nativeEvent.contentOffset.y); },
  }), [page, isShown]);
  useEffect(() => { if (atStart) scroll.current?.scrollTo({ y: 0, animated: true }); }, [atStart]);

  useEffect(() => {
    if (!open) return;
    note({ what: 'sheet', name, step: 'opens' });
    return () => {
      note({ what: 'sheet', name, step: 'closed' });
      noteWindows();
    };
  }, [open, name]);
  const closeBy = (step: 'closing by back' | 'closing by its button' | 'closing by a tap outside') => () => {
    note({ what: 'sheet', name, step });
    onClose();
  };

  useEffect(() => (open ? sheets.add(() => close.current()) : undefined), [open]);

  useEffect(() => {
    if (!isShown) return;
    still.hold();
    below.setValue(80);
    Animated.timing(below, { toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    return screens.hold;
  }, [isShown, below, still]);

  const frame = {
    keyboardShouldPersistTaps: 'handled', showsVerticalScrollIndicator: false, style: styles.scroll,
    contentContainerStyle: { paddingHorizontal: EDGE, paddingTop: 16, paddingBottom: footer ? 16 : space + 20 },
  } as const;
  return (
    <Modal
      visible={isShown} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent
      onShow={() => note({ what: 'sheet', name, step: 'on screen' })} onRequestClose={onBack ?? closeBy('closing by back')}
    >
      <KeyboardAvoidingView
        behavior="padding" keyboardVerticalOffset={-bottom} style={[styles.shade, { paddingTop: top + 24 }]} {...still.catcher} {...taps}
      >
        {/* TalkBack has the X for this. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={closeBy('closing by a tap outside')} importantForAccessibility="no" />
        <Animated.View style={[styles.sheet, { transform: [{ translateY: below }] }]}>
          <View style={styles.top}>
            <View style={styles.names}>
              <View style={styles.title}>
                <View accessible accessibilityRole="header" style={styles.text}>
                  {onRename ? <SnugTitle key={`${title} ${fontScale}`}>{title}</SnugTitle> : <Text kind="title" size={32} lines={3}>{title}</Text>}
                </View>
                {onRename && (
                  <Press name="pencil" onPress={onRename} accessibilityLabel="Change the name" style={styles.pencil}>
                    <Icon name="pencil" size={22} colour="quiet" />
                  </Press>
                )}
              </View>
              {subtitle && <Text colour="quiet" lines={3}>{subtitle}</Text>}
            </View>
            <IconButton icon="close" label="Close" colour="button" onPress={closeBy('closing by its button')} />
          </View>
          {rows ? <FlatList key={page} {...frame} {...rows} /> : <ScrollView key={page} ref={scroll} {...frame} {...paged}>{children}</ScrollView>}
          {footer && <View style={{ paddingHorizontal: EDGE, paddingTop: 12, paddingBottom: space + 20 }}>{footer}</View>}
          <View style={{ height: buttons }} />
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** As wide as its words, to keep the pencil beside them. Android makes a title of two lines as wide as it can be. */
function SnugTitle({ children }: { children: string }) {
  const [width, setWidth] = useState<number>();
  const fit = ({ nativeEvent: { lines } }: TextLayoutEvent) => {
    // With the room that Text keeps at the end.
    if (width === undefined && lines.length > 1) setWidth(Math.ceil(Math.max(...lines.map((line) => line.width))) + 5);
  };
  return <Text kind="title" size={32} lines={3} onTextLayout={fit} style={{ width }}>{children}</Text>;
}

const styles = StyleSheet.create({
  shade: { flex: 1, justifyContent: 'flex-end', backgroundColor: SHADE },
  sheet: { flexShrink: 1, backgroundColor: colours.card, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: EDGE, paddingTop: 20 },
  names: { flex: 1 },
  title: { flexDirection: 'row', alignItems: 'center' },
  text: { flexShrink: 1 },
  // The area to press is larger than what is seen, and makes the title no taller.
  pencil: { width: 48, height: 48, marginVertical: -6, marginLeft: -6, alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 0, flexShrink: 1 },
});
