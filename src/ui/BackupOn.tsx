import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { CopyInfo } from '../../server/src/shared';
import { copyKey } from '../device/backup';
import { readKey, reasonOf } from '../view/backup';
import type { BackupState } from '../view/backup';
import { SCRIPT, broughtText, copyText, newKeyText, notBroughtText, showBackup } from '../view/backupText';
import { useApp } from './app';
import { Button } from './Button';
import { Card, Row, RowCard } from './Card';
import { Field } from './Field';
import { Code, Fingerprint } from './Fingerprint';
import { useLive } from './live';
import { useOnce } from './once';
import { Sheet } from './Sheet';
import { useStill } from './still';
import { Text } from './Text';

/** The screen of the online backup while it is on. */
export function BackupOn({ state, onMessage, onSheet }: { state: BackupState; onMessage(text: string): void; onSheet(isOpen: boolean): void }) {
  const app = useApp();
  const { backup } = app;
  const { value: key } = useLive(() => backup.key());
  const [sheet, setSheet] = useState<'copies' | 'key' | 'newKey' | 'off' | null>(null);
  // These stay while their sheet closes.
  const [copies, setCopies] = useState<CopyInfo[] | null>(null);
  const [copy, setCopy] = useState<CopyInfo | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isKeyShown, setKeyShown] = useState(false);
  const [typed, setTyped] = useState('');
  const [isWorking, setWorking] = useState(false);
  const { failed, clear, once, isBusy } = useOnce();
  // The second tap of a double one must not answer the sheet that the first one opened.
  const still = useStill();

  const open = (next: typeof sheet) => {
    clear();
    still.hold();
    setSheet(next);
    onSheet(next !== null);
  };
  const close = () => { if (!isBusy()) open(null); };
  const chooseCopy = () => {
    setCopies(null);
    setCopy(null);
    setProblem(null);
    open('copies');
    backup.copies().then(setCopies, (error: unknown) => setProblem(notBroughtText(reasonOf(error))));
  };
  const bringBack = () => once(async () => {
    setWorking(true);
    setProblem(null);
    try {
      const rows = await backup.bringBack(copy!.id);
      open(null);
      onMessage(broughtText(rows));
    } catch (error) {
      setProblem(notBroughtText(reasonOf(error)));
    } finally {
      setWorking(false);
    }
  });

  const enterKey = () => {
    const use = readKey(typed);
    setProblem(use ? null : 'That is not a whole key. It starts with replog- and is 71 characters long.');
    if (!use) return;
    once(async () => {
      setWorking(true);
      try {
        const address = (await backup.address())!;
        const missing = await backup.check(address, use);
        if (missing) {
          setProblem(newKeyText(missing));
          return;
        }
        await backup.turnOn(address, use);
        open(null);
        onMessage('It goes on with the new key');
      } finally {
        setWorking(false);
      }
    });
  };

  const shown = showBackup(state, app.now(), app.timeZone);
  const isKeyOld = shown.problem !== null && state.problem === 'key';
  const dayOf = (one: CopyInfo) => copyText(one.taken_at, app.now(), app.timeZone);
  return (
    <View style={styles.parts}>
      <Card style={styles.card}>
        <View style={styles.texts}>
          <Text size={19}>{shown.last}</Text>
          {shown.waiting && <Text colour="quiet">{shown.waiting}</Text>}
          <View accessibilityLiveRegion="polite">{shown.problem && <Text>{shown.problem}</Text>}</View>
        </View>
        {isKeyOld && (
          <>
            <Text>If you did that on another phone, enter its key here.</Text>
            <Button kind="main" text="Enter the new key" onPress={() => { setTyped(''); setProblem(null); open('newKey'); }} />
            <Text>{`If not, run “${SCRIPT}” on your Mac and send it the fingerprint of this phone:`}</Text>
            {key && <Fingerprint of={key} onMessage={onMessage} />}
          </>
        )}
        <Button kind="other" text="Back up now" disabled={state.isRunning} onPress={backup.wake} />
      </Card>
      <RowCard>
        <Row title="Bring back a weekly copy" detail="Gets back what was deleted" onPress={chooseCopy} />
        <Row title="Add another phone" onPress={() => { setKeyShown(false); open('key'); }} />
        <Row title="Turn off on this phone" onPress={() => open('off')} />
      </RowCard>

      <Sheet name="backup copies" title={copy ? `Bring back ${dayOf(copy).day}?` : 'Weekly copies'} open={sheet === 'copies'} onClose={close}>
        <View style={styles.answers} {...still.catcher}>
          {problem && <Text>{problem}</Text>}
          {copy ? (
            <>
              <Text>Everything deleted since then comes back, also what you deleted on purpose. The rest stays as it is now.</Text>
              {isWorking && <Text colour="quiet">This can take a minute. Leave RepLog open.</Text>}
              <Button kind="main" text={isWorking ? 'Bringing back' : 'Bring it back'} disabled={isWorking} onPress={bringBack} />
              <Button
                kind="other" text="Cancel" disabled={isWorking}
                onPress={() => {
                  still.hold();
                  setProblem(null);
                  setCopy(null);
                }}
              />
            </>
          ) : copies ? (
            <>
              {copies.length === 0 && <Text>There is none yet. The first one is made on a Monday.</Text>}
              <View>
                {copies.map((one) => (
                  <Row
                    key={one.id} title={dayOf(one).day} value={dayOf(one).ago}
                    onPress={() => {
                      still.hold();
                      setCopy(one);
                    }}
                  />
                ))}
              </View>
            </>
          ) : !problem && <Text colour="quiet">Looking for them</Text>}
        </View>
      </Sheet>
      <Sheet name="backup key" title="Add another phone" open={sheet === 'key'} onClose={close}>
        <View style={styles.answers} {...still.catcher}>
          <Text>On the other phone, open Settings, Online backup, “I have a key already”. Enter the address and the key of this phone.</Text>
          <Text colour="quiet">Who has the key can read and change your workouts. If you keep it, then only in a password manager. A lost key loses nothing: a new one can take its place.</Text>
          {isKeyShown && key ? (
            <>
              <Address />
              <Code>{key}</Code>
              <Button kind="other" text="Copy the key" onPress={() => copyKey(key)} />
            </>
          ) : <Button kind="other" text="Show the key" onPress={() => setKeyShown(true)} />}
        </View>
      </Sheet>
      <Sheet name="backup new key" title="Enter the new key" open={sheet === 'newKey'} onClose={close}>
        <View style={styles.answers} {...still.catcher}>
          <Text>Your other phone shows it under Settings, Online backup, “Add another phone”.</Text>
          <Field label="Key" value={typed} onChange={(text) => { setProblem(null); setTyped(text); }} code focus />
          <View accessibilityLiveRegion="polite">{(problem || failed) && <Text>{problem ?? 'That did not work. Try again.'}</Text>}</View>
          <Button kind="main" text={isWorking ? 'Checking' : 'Check and go on'} disabled={isWorking} onPress={enterKey} />
        </View>
      </Sheet>
      <Sheet name="backup off" title="Turn off on this phone?" open={sheet === 'off'} onClose={close}>
        <View style={styles.answers} {...still.catcher}>
          <Text>What you log from now on is only on this phone. What is online stays there, and you can turn it on again.</Text>
          {failed && <Text>That did not work. It is still on.</Text>}
          <Button
            kind="main" text="Turn off"
            onPress={() => once(async () => {
              await backup.turnOff();
              open(null);
            })}
          />
          <Button kind="other" text="Keep it on" onPress={close} />
        </View>
      </Sheet>
    </View>
  );
}

function Address() {
  const { backup } = useApp();
  const { value } = useLive(backup.address);
  // It is typed on the other phone, and works without this.
  return value && <Code>{value.replace('https://', '')}</Code>;
}

const styles = StyleSheet.create({
  parts: { gap: 26, marginTop: 20 },
  card: { gap: 16, paddingVertical: 16 },
  texts: { gap: 6 },
  answers: { gap: 12 },
});
