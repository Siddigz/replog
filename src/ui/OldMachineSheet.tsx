import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { attachOld } from '../view/joining';
import type { EarlierQuestion, Joined } from '../view/joining';
import type { OldMachine } from '../view/machines';
import { formatNumber } from '../view/numbers';
import { useApp } from './app';
import { Button, Press } from './Button';
import { Row } from './Card';
import { EarlierWeights } from './EmptyWeight';
import { MachineCard } from './MachineCard';
import { useOnce } from './once';
import { Sheet } from './Sheet';
import { Text } from './Text';

interface OldMachineSheetProps {
  exerciseId: string;
  setId: string;
  machines: OldMachine[];
  open: boolean;
  onJoined(joined: Joined): void;
  /** Also after No. */
  onClose(): void;
}

/** After the first set on a machine: whether it is one that was imported. The set is saved already. */
export function OldMachineSheet({ exerciseId, setId, machines, open, onJoined, onClose }: OldMachineSheetProps) {
  const app = useApp();
  const { failed, isBusy, clear, once } = useOnce();
  const [asks, setAsks] = useState<{ oldId: string; about: EarlierQuestion } | null>(null);
  useEffect(() => {
    clear();
    setAsks(null);
  }, [setId]);

  const [first] = machines;
  if (!first) return null;
  // Until Yes is saved, or its failure would not be seen.
  const close = () => { if (!isBusy()) onClose(); };
  const attach = (oldId: string, earlierIncluded?: boolean) => once(async () => {
    const result = await attachOld(app.store, { setId, oldId, earlierIncluded });
    if ('asks' in result) setAsks({ oldId, about: result.asks });
    else onJoined(result);
  });

  if (asks) {
    const { name, weight, unit } = asks.about;
    return (
      <EarlierWeights
        name={name} weight={`${formatNumber(weight)} ${unit}`} open={open} failed={failed} onClose={close}
        onAnswer={(included) => attach(asks.oldId, included)}
      />
    );
  }
  const single = machines.length === 1;
  return (
    <Sheet
      name="old machine"
      title={single ? `Is this your imported ${first.name}?` : 'Is this one of your imported machines?'}
      open={open} onClose={close}
    >
      {single ? <MachineCard exerciseId={exerciseId} name={first.name} lines={first.last} /> : (
        <View>
          {machines.map(({ id, name, last }) => (
            <Press key={id} onPress={() => attach(id)}><Row title={name} detail={last.join(', ') || undefined} /></Press>
          ))}
        </View>
      )}
      {failed && <Text style={styles.failed}>That was not saved. Try again.</Text>}
      <View style={styles.answers}>
        {single && <Button kind="main" text="Yes" onPress={() => attach(first.id)} />}
        <Button kind="other" text={single ? 'No' : 'None of these'} onPress={close} />
      </View>
      <Text colour="quiet">
        {single ? 'Your set is saved. Yes adds it to your old sets on that machine.' : 'Your set is saved. Tap a machine to add it to your old sets there.'}
      </Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  failed: { marginTop: 14 },
  answers: { gap: 10, marginTop: 20, marginBottom: 14 },
});
