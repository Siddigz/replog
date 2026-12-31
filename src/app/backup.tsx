import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useBackup } from '../ui/backup';
import { BackupOn } from '../ui/BackupOn';
import { BackupSetup } from '../ui/BackupSetup';
import { Header } from '../ui/Header';
import { readProblem } from '../ui/Problem';
import { Screen } from '../ui/Screen';
import { Failure } from '../ui/Start';
import { Toast } from '../ui/Toast';
import type { Message } from '../ui/Toast';

export default function Backup() {
  const router = useRouter();
  const live = useBackup();
  const state = live.value;
  const [message, setMessage] = useState<Message | null>(null);
  const [isAsking, setAsking] = useState(false);
  const say = (text: string) => setMessage({ text });
  if (!state && live.error) return <Failure error={live.error} onRetry={live.reload} />;
  return (
    <>
      <Screen problem={readProblem(live)}>
        <Header title="Online backup" onBack={() => router.back()} />
        {state && (state.isOn ? <BackupOn state={state} onMessage={say} onSheet={setAsking} /> : <BackupSetup wasOn={state.wasOn} onMessage={say} />)}
      </Screen>
      <Toast message={isAsking ? null : message} onDone={() => setMessage(null)} />
    </>
  );
}
