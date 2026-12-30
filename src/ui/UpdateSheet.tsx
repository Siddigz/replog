import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { isAllowed } from '../device/updates';
import { showRow, showUpdate } from '../view/updates';
import { Button, Press } from './Button';
import { Row, RowCard } from './Card';
import { Icon } from './Icon';
import { useLive } from './live';
import { Sheet } from './Sheet';
import { Text } from './Text';
import { colours } from './theme';
import { useApp } from './app';
import { installed, useDailyCheck, useUpdates } from './updates';
import { WayOut } from './WayOut';

/** The line for Settings, in a card of its own. It checks at once, and the sheet has the answer. */
export function UpdateCard() {
  const { update, updater } = useUpdates();
  const [isOpen, setOpen] = useState(false);
  const check = () => {
    setOpen(true);
    void updater.check();
  };
  return (
    <View style={styles.card}>
      <RowCard>
        <Row title="Check for updates" detail={showRow(update)} value={`Version ${installed}`} onPress={check} />
      </RowCard>
      <UpdateSheet open={isOpen} onClose={() => setOpen(false)} />
    </View>
  );
}

/** For the first screen: checks once a day, and shows a small line when a new version is ready and no workout is going on. */
export function UpdateLine() {
  const { update } = useUpdates();
  const isWorkoutOpen = useWorkoutOpen();
  const [isOpen, setOpen] = useState(false);
  useDailyCheck();
  return (
    <>
      {update.step === 'ready' && isWorkoutOpen === false && (
        <Press onPress={() => setOpen(true)} style={styles.line}>
          <Text colour="quiet">Update ready</Text>
          <Icon name="forward" size={16} colour="quiet" />
        </Press>
      )}
      <UpdateSheet open={isOpen} onClose={() => setOpen(false)} />
    </>
  );
}

function UpdateSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const { update, updater } = useUpdates();
  const isWorkoutOpen = useWorkoutOpen();
  // Unknown counts as open, so that the button is never on too early.
  const { text, problem, reason, hasWayOut, staysOpen, changes, note, share, buttons } = showUpdate(update, {
    isWorkoutOpen: isWorkoutOpen !== false, isAllowed: isAllowed(),
  });
  const close = () => {
    if (staysOpen) return;
    updater.clear();
    onClose();
  };
  const act = {
    check: () => { void updater.check(); },
    download: () => { void updater.download(); },
    install: () => { void updater.install(); },
    ask: updater.askAgain,
    cancel: updater.cancel,
  };
  return (
    <Sheet title="Updates" subtitle={`Version ${installed} is installed`} open={open} onClose={close}>
      <View style={styles.parts}>
        {(text || problem) && (
          <View accessibilityLiveRegion="polite" style={styles.texts}>
            {text && <Text size={19}>{text}</Text>}
            {problem && <Text>{problem}</Text>}
            {reason && <Text size={13} colour="quiet">{reason}</Text>}
          </View>
        )}
        {hasWayOut && <WayOut />}
        {share !== undefined && <View style={styles.track}><View style={[styles.done, { width: `${share * 100}%` }]} /></View>}
        {changes && (
          <View style={styles.texts}>
            <Text colour="quiet">What changed</Text>
            <Text>{changes}</Text>
          </View>
        )}
        {note && <Text colour="quiet">{note}</Text>}
        <View style={styles.buttons}>
          {buttons.map(({ text: name, does, off }, i) => (
            <Button key={does} kind={i === 0 ? 'main' : 'other'} text={name} disabled={off} onPress={act[does]} />
          ))}
        </View>
      </View>
    </Sheet>
  );
}

/** Null until it is known. */
function useWorkoutOpen(): boolean | null {
  const app = useApp();
  return useLive(async () => await app.store.openWorkout() !== null).value;
}

const styles = StyleSheet.create({
  card: { marginTop: 26 },
  line: { minHeight: 48, marginVertical: -12, flexDirection: 'row', alignItems: 'center', gap: 6 },
  parts: { gap: 18 },
  texts: { gap: 6 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: colours.button },
  done: { height: 8, borderRadius: 4, backgroundColor: colours.steel },
  buttons: { gap: 10 },
});
