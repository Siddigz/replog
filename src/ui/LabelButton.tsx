import { useEffect, useRef, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import type { MachineLabel } from '../core/labels';
import { photographLabel } from '../device/labels';
import { readLabelFor } from '../view/gymList';
import type { MachineType } from '../view/gymList';
import { Button } from './Button';
import { Text } from './Text';

interface LabelButtonProps {
  types: MachineType[] | null;
  /** Whether the sheet it is on is open. What is read after that is dropped. */
  open: boolean;
  onRead(label: MachineLabel<MachineType>): void;
}

/** Reads the name of a machine from a photo, which is not kept. */
export function LabelButton({ types, open, onRead }: LabelButtonProps) {
  const [state, setState] = useState<'ready' | 'busy' | 'nothing' | 'failed'>('ready');
  // The photo that is waited for. Another one, or closing the sheet, takes its place.
  const current = useRef(0);
  useEffect(() => {
    setState('ready');
    return () => { current.current++; };
  }, [open]);

  const read = () => {
    if (!types || state === 'busy') return;
    Keyboard.dismiss();
    const photo = ++current.current;
    const finish = (next: typeof state) => { if (photo === current.current) setState(next); };
    setState('busy');
    photographLabel().then((lines) => {
      if (photo !== current.current) return;
      const label = lines && readLabelFor(lines, types);
      if (label) onRead(label);
      finish(lines && !label ? 'nothing' : 'ready');
    }).catch(() => finish('failed'));
  };

  return (
    <View style={styles.box}>
      <Button kind="outline" text={state === 'busy' ? 'Reading the photo' : 'Read it from a photo'} disabled={!types || state === 'busy'} onPress={read} />
      {state === 'nothing' && <Text colour="quiet">No name found. Try again from closer, or type it.</Text>}
      {state === 'failed' && <Text colour="quiet">That did not work. Try again, or type the name.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: 8, marginBottom: 18 } });
