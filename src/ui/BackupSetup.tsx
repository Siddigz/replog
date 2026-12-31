import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { allowsHttp } from '../device/backup';
import { readKey, storeAddress } from '../view/backup';
import { SCRIPT, missingText } from '../view/backupText';
import { useApp } from './app';
import { Button } from './Button';
import { Card, Row, RowCard } from './Card';
import { Field } from './Field';
import { Fingerprint } from './Fingerprint';
import { useImportFirst } from './importFirst';
import { useLive } from './live';
import { useOnce } from './once';
import { Sheet } from './Sheet';
import { useStill } from './still';
import { Heading, Text } from './Text';

/** The screen of the online backup while it is off. */
export function BackupSetup({ wasOn, onMessage }: { wasOn: boolean; onMessage(text: string): void }) {
  const { backup } = useApp();
  // It changes when another one is made.
  const [keys, setKeys] = useState(0);
  const { value: key, error } = useLive(() => backup.key(), String(keys));
  const importFirst = useImportFirst();
  const [address, setAddress] = useState('');
  const [hasOwnKey, setHasOwnKey] = useState(false);
  const [ownKey, setOwnKey] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [isKeyUsed, setKeyUsed] = useState(false);
  const [isChecking, setChecking] = useState(false);
  const [sheet, setSheet] = useState<'import' | 'key' | null>(null);
  const { failed, clear, once } = useOnce();
  const still = useStill();

  useEffect(() => {
    backup.address().then((saved) => { if (saved) setAddress((typed) => typed || saved); }).catch(() => {});
  }, [backup]);

  const open = (next: typeof sheet) => {
    clear();
    still.hold();
    setSheet(next);
  };
  const change = (set: (text: string) => void) => (text: string) => {
    setProblem(null);
    set(text);
  };
  const type = (text: string) => {
    change(setAddress)(text);
    // Android can close the app while they are at the Mac. It is no harm when this fails.
    backup.keepTyped(text).catch(() => {});
  };

  const turnOn = async (at: string, use: string) => {
    setChecking(true);
    try {
      const missing = await backup.check(at, use);
      if (missing) {
        setProblem(missingText(missing, hasOwnKey));
        setKeyUsed(missing === 'used key');
        return;
      }
      await backup.turnOn(at, use);
      onMessage('The online backup is on');
    } catch {
      setProblem('That did not work. Try again.');
    } finally {
      setChecking(false);
    }
  };
  const start = (isAsked: boolean) => {
    if (isChecking) return;
    const at = storeAddress(address, allowsHttp);
    const use = hasOwnKey ? readKey(ownKey) : key;
    setProblem(null);
    if (!at) setProblem('That is not a whole address. It looks like replog.name.workers.dev.');
    else if (!use) setProblem(hasOwnKey ? 'That is not a whole key. It starts with replog- and is 71 characters long.' : 'The key could not be read. Try again.');
    else if (importFirst && !isAsked) open('import');
    else void turnOn(at, use);
  };

  return (
    <View style={styles.parts} {...still.catcher}>
      <Text>Everything in RepLog also goes to an online copy of your own: workouts, body weight, notes and the places of your gyms. A new phone gets it all from there. It is free, and you set it up once, on your Mac.</Text>
      {importFirst && <Text colour="quiet">{importFirst}</Text>}

      <View style={styles.part}>
        <Heading>{hasOwnKey ? 'Your key' : 'On your Mac'}</Heading>
        <Card style={styles.card}>
          {hasOwnKey ? (
            <>
              <Field label="Key" value={ownKey} onChange={change(setOwnKey)} code />
              <Text size={15} colour="quiet">Your other phone shows it under Settings, Online backup, “Add another phone”.</Text>
            </>
          ) : (
            <>
              <Text>{`In Terminal, in the folder of RepLog, run “${SCRIPT}”. Each step is in docs/backup.md on RepLog’s page on GitHub. It asks for the fingerprint of this phone, which is no secret.`}</Text>
              <Text>Send it to your Mac, for example by email:</Text>
              {key && <Fingerprint of={key} onMessage={onMessage} />}
              {!key && error && <Text>The fingerprint could not be read. Close RepLog and open it again.</Text>}
            </>
          )}
        </Card>
      </View>

      <View style={styles.part}>
        <Heading>On this phone</Heading>
        <Card style={styles.card}>
          <Field label={hasOwnKey ? 'Address your other phone shows' : 'Address your Mac shows at the end'} value={address} onChange={type} code />
          {!problem && <Text size={15} colour="quiet">Type it as you see it there, like replog.name.workers.dev.</Text>}
          {problem && <View accessibilityLiveRegion="polite"><Text>{problem}</Text></View>}
          <Button kind="main" text={isChecking ? 'Checking' : 'Check and turn on'} disabled={isChecking} onPress={() => start(false)} />
        </Card>
      </View>

      <RowCard>
        <Row
          title={hasOwnKey ? 'Use the key of this phone' : 'I have a key already'}
          detail={hasOwnKey ? undefined : 'From another phone'}
          disabled={isChecking}
          onPress={() => {
            still.hold();
            setProblem(null);
            setHasOwnKey(!hasOwnKey);
          }}
        />
        {(wasOn || isKeyUsed) && !hasOwnKey && <Row disabled={isChecking} title="Make a new key" detail="If someone else may have the old one" onPress={() => open('key')} />}
      </RowCard>

      <Sheet name="backup on" title="Turn on the backup now?" open={sheet === 'import'} onClose={() => open(null)}>
        <View style={styles.answers} {...still.catcher}>
          <Text>{importFirst ?? ''}</Text>
          <Button kind="main" text="Turn on" onPress={() => { open(null); start(true); }} />
          <Button kind="other" text="Not yet" onPress={() => open(null)} />
        </View>
      </Sheet>
      <Sheet name="make key" title="Make a new key?" open={sheet === 'key'} onClose={() => open(null)}>
        <View style={styles.answers} {...still.catcher}>
          <Text>{`Then run “${SCRIPT}” on your Mac and paste the new fingerprint. From then on the old key does not work any more, also on other phones.`}</Text>
          {failed && <Text>That did not work. Nothing was changed.</Text>}
          <Button
            kind="main" text="Make a new key"
            onPress={() => once(async () => {
              await backup.replaceKey();
              setKeys(keys + 1);
              setProblem(null);
              setKeyUsed(false);
              open(null);
              onMessage('New key made');
            })}
          />
          <Button kind="other" text="Keep the old one" onPress={() => open(null)} />
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  parts: { gap: 26, marginTop: 14 },
  part: { gap: 10 },
  card: { gap: 12 },
  answers: { gap: 12 },
});
