import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { toLocal } from '../core/dates';
import { NotFitnotesError, readFitnotes, readImported, removeFitnotes } from '../data/fitnotes';
import type { FitnotesData } from '../data/fitnotes';
import { BadBackupError, exportCsv, exportJson, importJson, previewJson } from '../data/transfer';
import type { Preview } from '../data/transfer';
import { readChosen, removeCopies, shareFile } from '../device/files';
import { exportName, importedText, previewLines, removedText } from '../view/files';
import { useApp } from './app';
import { Button } from './Button';
import { Row, RowCard } from './Card';
import { useGo } from './go';
import { useLive } from './live';
import { useOnce } from './once';
import { openReview, useReview } from './review';
import { Sheet } from './Sheet';
import { Text } from './Text';
import type { Message } from './Toast';

type Chosen = { fitnotes: FitnotesData } | { text: string; preview: Preview };

/** The part of Settings about files and the backup. */
export function DataCard({ onMessage, onSheet }: { onMessage(message: Message): void; onSheet(isOpen: boolean): void }) {
  const app = useApp();
  const go = useGo();
  const review = useReview();
  const { value: imported } = useLive(() => readImported(app.db));
  const [sheet, setSheet] = useState<'export' | 'restore' | 'remove' | 'refused' | null>(null);
  // These stay while their sheet closes.
  const [restore, setRestore] = useState<{ text: string; preview: Preview } | null>(null);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState<'import' | 'export' | null>(null);
  const isBusy = useRef(false);
  const { failed, clear, once, isBusy: isSaving } = useOnce();
  useEffect(removeCopies, []);

  const open = (next: typeof sheet) => {
    clear();
    setSheet(next);
    onSheet(next !== null);
  };
  const close = () => { if (!isSaving()) open(null); };
  /** One at a time. */
  const work = async (what: 'import' | 'export', own: () => Promise<void>) => {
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
    try {
      const chosen = await readChosen<Chosen>({
        database: async (source) => ({ fitnotes: await readFitnotes(source) }),
        text: async (text) => ({ text, preview: await previewJson(app.db, text) }),
      });
      if (!chosen) return;
      if ('fitnotes' in chosen) {
        await openReview(app, chosen.fitnotes);
        await go('/import');
      } else {
        setRestore(chosen);
        open('restore');
      }
    } catch (error) {
      setWhy(error instanceof NotFitnotesError || error instanceof BadBackupError ? error.message : 'This file could not be read.');
      open('refused');
    }
  });
  const send = (kind: 'json' | 'csv') => {
    open(null);
    void work('export', async () => {
      try {
        const text = await (kind === 'json' ? exportJson(app.db) : exportCsv(app.db));
        await shareFile(exportName(kind, toLocal(app.now(), app.timeZone).date), text, kind === 'json' ? 'application/json' : 'text/csv');
      } catch {
        onMessage({ text: 'The export did not work. Try again.' });
      }
    });
  };

  const lines = restore ? previewLines(restore.preview) : [];
  return (
    <>
      <RowCard>
        <Row title="Export" value={busy === 'export' ? 'Working' : undefined} onPress={() => open('export')} />
        <Row
          title="Import a file" detail="From RepLog or FitNotes" value={busy === 'import' ? 'Reading' : undefined}
          onPress={() => { void choose(); }}
        />
        {review && !review.result && <Row title="Go on with the FitNotes import" onPress={() => { void go('/import'); }} />}
        {imported && <Row title="Remove the FitNotes import" detail={importedText(imported)} onPress={() => open('remove')} />}
        <Row title="Online backup" value="Not set up yet" />
      </RowCard>

      <Sheet title="Export" open={sheet === 'export'} onClose={close}>
        <View style={styles.parts}>
          <Button kind="other" text="Everything (to restore later)" onPress={() => send('json')} />
          <Button kind="other" text="Sets (for a spreadsheet)" onPress={() => send('csv')} />
        </View>
      </Sheet>
      <Sheet title={lines.length > 0 ? 'Restore this file?' : 'Nothing new'} open={sheet === 'restore'} onClose={close}>
        <View style={styles.parts}>
          {lines.length > 0 ? (
            <>
              <Text colour="quiet">It adds</Text>
              <View>{lines.map((line) => <Text key={line} size={19}>{line}</Text>)}</View>
              <Text colour="quiet">What is here stays, unless the file has a newer version of it.</Text>
              {failed && <Text>That did not work. Nothing was changed.</Text>}
              <Button
                kind="main" text="Restore"
                onPress={() => once(async () => {
                  await importJson(app.db, restore!.text);
                  open(null);
                  onMessage({ text: 'Restored' });
                })}
              />
              <Button kind="other" text="Cancel" onPress={close} />
            </>
          ) : <Text>Everything in this file is already here.</Text>}
        </View>
      </Sheet>
      <Sheet title="Remove the FitNotes import?" open={sheet === 'remove'} onClose={close}>
        <View style={styles.parts}>
          {imported && <Text size={19}>{importedText(imported)}</Text>}
          <Text colour="quiet">What you logged or changed since stays. You can import the file again.</Text>
          {failed && <Text>That did not work. Nothing was changed.</Text>}
          <Button
            kind="main" text="Remove"
            onPress={() => once(async () => {
              const removed = await removeFitnotes(app.db);
              open(null);
              onMessage({ text: removedText(removed) });
            })}
          />
          <Button kind="other" text="Keep it" onPress={close} />
        </View>
      </Sheet>
      <Sheet title="Not imported" open={sheet === 'refused'} onClose={close}>
        <Text>{`${why} Nothing was changed.`}</Text>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({ parts: { gap: 12 } });
