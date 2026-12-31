import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { deleteMachine, joinMachines, joinable } from '../view/joining';
import type { EarlierQuestion, JoinOption, Joined } from '../view/joining';
import { formatNumber } from '../view/numbers';
import { useApp } from './app';
import { Button } from './Button';
import { Row } from './Card';
import { EarlierWeights } from './EmptyWeight';
import { useOnce } from './once';
import { Sheet } from './Sheet';
import { Text } from './Text';

interface MergeSheetProps {
  machineId: string;
  title: string;
  /** To delete it, which offers joining first. */
  deletes: boolean;
  /** How many sets it has. */
  sets: number;
  open: boolean;
  onClose(): void;
  onJoined(joined: Joined): void;
  onDeleted(): void;
}

/** Joins a machine with another one of its type, or deletes it. */
export function MergeSheet({ machineId, title, deletes, sets, open, onClose, onJoined, onDeleted }: MergeSheetProps) {
  const app = useApp();
  const { failed, isBusy, clear, once } = useOnce();
  const [others, setOthers] = useState<JoinOption[] | null>(null);
  const [isDeleting, setDeleting] = useState(deletes);
  const [chosen, setChosen] = useState<JoinOption | null>(null);
  const [asks, setAsks] = useState<EarlierQuestion | null>(null);
  const read = () => once(async () => setOthers(await joinable(app.store, machineId)));
  useEffect(read, [machineId]);

  // The second tap of a double one must not press what comes next.
  const choose = (one: JoinOption | null) => once(async () => setChosen(one));
  const close = () => { if (!isBusy()) onClose(); };
  const problem = (text: string) => failed && <Text style={styles.space}>{text}</Text>;
  const notSaved = problem('That was not saved. Try again.');

  if (!others) {
    return (
      <Sheet name="join unread" title={title} open={open && failed} onClose={onClose}>
        {problem('The machines could not be read.')}
        <Button kind="main" text="Try again" onPress={read} />
      </Sheet>
    );
  }

  if (isDeleting) {
    const canJoin = others.length > 0;
    const what = sets === 0 ? 'It has no sets.' : `Its ${sets === 1 ? 'set goes' : `${sets} sets go`} out of sight with it.`;
    return (
      <Sheet name="delete machine" title={`Delete ${title}?`} open={open} onClose={close}>
        <Text>{canJoin ? `${what} Is it the same as another machine? Join it with that one instead, and nothing is lost.` : what}</Text>
        <View style={styles.answers}>
          {problem('That was not deleted. Try again.')}
          {canJoin && (
            <Button
              kind="main" text="Join it with another"
              onPress={() => {
                clear();
                setDeleting(false);
              }}
            />
          )}
          <Button
            kind={canJoin ? 'other' : 'main'} text="Delete"
            onPress={() => once(async () => {
              await deleteMachine(app.store, machineId);
              onDeleted();
            })}
          />
        </View>
        <Text colour="quiet">You can bring it back from the settings of any gym, or of Home.</Text>
      </Sheet>
    );
  }

  const join = (otherId: string, earlierIncluded?: boolean) => once(async () => {
    const result = await joinMachines(app.store, { machineId, otherId, earlierIncluded });
    if ('asks' in result) setAsks(result.asks);
    else onJoined(result);
  });
  if (chosen && asks) {
    return (
      <EarlierWeights
        name={asks.name} weight={`${formatNumber(asks.weight)} ${asks.unit}`} open={open} failed={failed} onClose={close}
        onAnswer={(included) => join(chosen.id, included)}
      />
    );
  }
  if (chosen) {
    return (
      <Sheet name="join machines" title={`Join with ${chosen.name}?`} subtitle={title} open={open} onClose={close}>
        <Text>They become one machine called {chosen.name}, with the sets and the gyms of both.</Text>
        <View style={styles.answers}>
          {notSaved}
          <Button kind="main" text="Join" onPress={() => join(chosen.id)} />
          <Button kind="other" text="Choose another" onPress={() => choose(null)} />
        </View>
        <Text colour="quiet">You can undo it right after, but not later.</Text>
      </Sheet>
    );
  }
  return (
    <Sheet name="join machine" title="Which one is the same machine?" subtitle={title} open={open} onClose={close}>
      {others.map((one) => <Row key={one.id} title={one.name} detail={one.detail ?? undefined} onPress={() => choose(one)} />)}
      {others.length === 0 && <Text>There is no other machine of this type.</Text>}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  space: { marginBottom: 14 },
  answers: { gap: 10, marginTop: 20, marginBottom: 14 },
});
