import { useNavigation } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { toLocal } from '../core/dates';
import { NotFitnotesError, nameImported, readFitnotes, readImported, removeFitnotes } from '../data/fitnotes';
import type { FitnotesData } from '../data/fitnotes';
import { BadBackupError, exportCsv, exportJson, importJson, previewJson } from '../data/transfer';
import type { Preview } from '../data/transfer';
import { checkClock, readWorkoutCsv } from '../data/workoutCsv';
import { readChosen, shareFile, writeExport } from '../device/files';
import { readProgress } from '../data/importProgress';
import { exportName, lastExportText, noteExport, previewLines } from '../view/files';
import { foundText, goOnText, progressText, removalText } from '../view/review';
import { useApp } from './app';
import { BackupRow } from './BackupRow';
import { Button } from './Button';
import { Row, RowCard } from './Card';
import { useGo } from './go';
import { useLive } from './live';
import { useOnce } from './once';
import { openReview, useReview } from './review';
import { Sheet } from './Sheet';
import { useStill } from './still';
import { Text } from './Text';
import type { Message } from './Toast';

type Chosen = { other: FitnotesData } | { text: string; preview: Preview };

/** The part of Settings about files and the backup. */
export function DataCard({ onMessage, onSheet }: { onMessage(message: Message): void; onSheet(isOpen: boolean): void }) {
  const app = useApp();
  const go = useGo();
  const navigation = useNavigation();
  const review = useReview();
  const { value: imported } = useLive(() => readImported(app.db));
  const { value: lastExport } = useLive(() => lastExportText(app.db, app.now(), app.timeZone));
  const { value: goOn } = useLive(async () => goOnText(app.db, await readImported(app.db) !== null));
  const { value: progress } = useLive(() => readProgress(app.db));
  const [sheet, setSheet] = useState<'export' | 'restore' | 'remove' | 'refused' | null>(null);
  // These stay while their sheet closes.
  const [restore, setRestore] = useState<{ text: string; preview: Preview } | null>(null);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState<'import' | 'export' | 'restore' | null>(null);
  const isBusy = useRef(false);
  // The second tap of a double one must not answer the sheet that the first one opened.
  const still = useStill();
  const { failed, clear, once, isBusy: isSaving } = useOnce();

  const open = (next: typeof sheet) => {
    clear();
    still.hold();
    setSheet(next);
    onSheet(next !== null);
  };
  const close = () => { if (!isSaving()) open(null); };
  /** One at a time. */
  const work = async (what: 'import' | 'export' | 'restore', own: () => Promise<void>) => {
    if (isBusy.current) return;
    isBusy.current = true;
    setBusy(what);
    try {
      await own();
    } finally {
      isBusy.current = false;
      setBusy(null);
    }
  };

  const choose = () => work('import', async () => {
    if (review && (review.share !== null || review.result)) {
      await go('/import');
      return;
    }
    try {
      const chosen = await readChosen<Chosen>({
        database: async (source) => ({ other: await readFitnotes(source) }),
        text: async (text) => {
          const other = readWorkoutCsv(text);
          return other ? { other } : { text, preview: await previewJson(app.db, text) };
        },
      });
      if (!chosen) return;
      if ('other' in chosen) {
        await checkClock(app.db, chosen.other);
        await openReview(app, chosen.other);
        // Left meanwhile, it is not put in front of something else. Settings has a row for it.
        if (navigation.isFocused()) await go('/import');
      } else if (navigation.isFocused()) {
        setRestore(chosen);
        open('restore');
      }
    } catch (error) {
      if (!navigation.isFocused()) return;
      setWhy(error instanceof NotFitnotesError || error instanceof BadBackupError ? error.message : 'This file could not be read.');
      open('refused');
    }
  });
  const send = (kind: 'json' | 'csv') => {
    open(null);
    const notDone = () => onMessage({ text: 'The export did not work. Try again.' });
    void work('export', async () => {
      try {
        const name = exportName(kind, toLocal(app.now(), app.timeZone).date);
        const uri = await writeExport(name, await (kind === 'json' ? exportJson(app.db) : exportCsv(app.db)), app.now());
        // Not waited for: Android does not always answer, and the next export must not wait for that.
        shareFile(uri, name, kind === 'json' ? 'application/json' : 'text/csv').then(async (wasSent) => {
          // The one for a spreadsheet cannot be restored.
          if (wasSent && kind === 'json') await noteExport(app.db, app.now());
        }).catch(notDone);
      } catch {
        notDone();
      }
    });
  };

  const { adds, also, stay } = previewLines(restore?.preview ?? { added: {}, deleted: {}, updated: {}, stayDeleted: {} });
  const isNews = adds.length + also.length > 0;
  return (
    <>
      <RowCard>
        <Row title="Export" detail={lastExport ?? undefined} value={busy === 'export' ? 'Working' : undefined} onPress={() => open('export')} />
        <Row
          title="Import a file" value={busy === 'import' ? 'Reading' : undefined}
          detail={(!review && goOn) || 'From RepLog or another workout app'}
          onPress={() => { void choose(); }}
        />
        {review && (
          <Row
            title={review.result ? 'See what was imported' : 'Go on with the import'}
            detail={!review.result && progress ? progressText(progress) : undefined} onPress={() => { void go('/import'); }}
          />
        )}
        {imported && <Row title="Remove the import" detail={foundText(imported)} onPress={() => open('remove')} />}
        <BackupRow />
      </RowCard>

      <Sheet name="export" title="Export" open={sheet === 'export'} onClose={close}>
        <View style={styles.parts} {...still.catcher}>
          <Button kind="other" text="Everything (to restore later)" onPress={() => send('json')} />
          <Button kind="other" text="Sets (for a spreadsheet)" onPress={() => send('csv')} />
        </View>
      </Sheet>
      <Sheet name="restore" title={isNews ? 'Restore this file?' : 'Nothing new'} open={sheet === 'restore'} onClose={close}>
        <View style={styles.parts} {...still.catcher}>
          {isNews ? (
            <>
              {adds.length > 0 && <Text colour="quiet">It adds</Text>}
              {adds.length > 0 && <View>{adds.map((line) => <Text key={line} size={19}>{line}</Text>)}</View>}
              {also.map((line) => <Text key={line} size={19}>{line}</Text>)}
              {stay && <Text colour="quiet">{stay}</Text>}
              <Text colour="quiet">What is newer here stays as it is.</Text>
              {failed && <Text>That did not work. Nothing was changed.</Text>}
              <Button
                kind="main" text={busy === 'restore' ? 'Restoring' : 'Restore'} disabled={busy === 'restore'}
                onPress={() => once(() => work('restore', async () => {
                  await app.backup.alone(async () => {
                    await importJson(app.db, restore!.text);
                    await nameImported(app.db);
                  });
                  open(null);
                  onMessage({ text: 'Restored' });
                }))}
              />
              <Button kind="other" text="Cancel" onPress={close} />
            </>
          ) : <Text>{stay ?? 'Nothing in this file is newer than what is here.'}</Text>}
        </View>
      </Sheet>
      <Sheet name="remove import" title="Remove the import?" open={sheet === 'remove'} onClose={close}>
        <View style={styles.parts} {...still.catcher}>
          {imported && <Text>{imported.isSent ? 'It can be in your online backup already, so it can’t be taken back any more.' : removalText(imported)}</Text>}
          {!imported?.isSent && <Text colour="quiet">You can import the file again.</Text>}
          {failed && <Text>That did not work. Nothing was changed.</Text>}
          {!imported?.isSent && (
            <Button
              kind="main" text="Remove"
              onPress={() => once(async () => {
                await removeFitnotes(app.db);
                open(null);
                onMessage({ text: 'Import removed' });
              })}
            />
          )}
          <Button kind="other" text="Keep it" onPress={close} />
        </View>
      </Sheet>
      <Sheet name="not imported" title="Not imported" open={sheet === 'refused'} onClose={close}>
        <Text>{`${why} Nothing was changed.`}</Text>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({ parts: { gap: 12 } });
