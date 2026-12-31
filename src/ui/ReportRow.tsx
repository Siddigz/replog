import { useRef } from 'react';
import { toLocal } from '../core/dates';
import { shareFile, writeExport } from '../device/files';
import { phoneProblems } from '../device/notifications';
import { readTrace } from '../device/trace';
import { reportOf } from '../view/trace';
import { useApp } from './app';
import { Row } from './Card';

/** Lets the owner send the log of what happened last. */
export function ReportRow({ onFailed }: { onFailed(): void }) {
  const app = useApp();
  const isBusy = useRef(false);
  const send = async () => {
    if (isBusy.current) return;
    isBusy.current = true;
    try {
      const name = `replog-problem-report-${toLocal(app.now(), app.timeZone).date}.txt`;
      const text = reportOf({ lines: await readTrace(), problems: phoneProblems(), timeZone: app.timeZone });
      const uri = await writeExport(name, text, app.now());
      // Not waited for, since Android does not always answer.
      shareFile(uri, name, 'text/plain').catch(onFailed);
    } catch {
      onFailed();
    } finally {
      isBusy.current = false;
    }
  };
  return <Row title="Send a problem report" onPress={() => { void send(); }} />;
}
