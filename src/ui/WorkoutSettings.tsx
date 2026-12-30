import { useState } from 'react';
import { settings } from '../view/settings';
import type { Settings } from '../view/settings';
import { useApp } from './app';
import { Row, RowCard } from './Card';
import { useLive } from './live';
import { StepRow } from './Stepper';
import { Units } from './Units';

type Own = Pick<Settings, 'weeklyGoal' | 'unit'>;

/** The part of Settings about workouts. `onFailed` is for a change that was not saved. */
export function WorkoutSettings({ onFailed }: { onFailed(): void }) {
  const app = useApp();
  const { get, set } = settings(app.store);
  const { value } = useLive(async () => ({ weeklyGoal: await get('weeklyGoal'), unit: await get('unit') }));
  // What was changed here, which can be ahead of what is saved.
  const [changed, setChanged] = useState<Partial<Own>>({});
  if (!value) return null;

  const { weeklyGoal, unit } = { ...value, ...changed };
  const change = <K extends keyof Own>(key: K, to: Settings[K]) => {
    setChanged((before) => ({ ...before, [key]: to }));
    set(key, to).catch(() => {
      setChanged(({ [key]: _, ...others }) => others as Partial<Own>);
      onFailed();
    });
  };
  const step = (by: number) => {
    const next = Math.min(Math.max(weeklyGoal + by, 1), 7);
    if (next !== weeklyGoal) change('weeklyGoal', next);
  };
  return (
    <RowCard>
      <StepRow
        title="Weekly goal" value={`${weeklyGoal} ${weeklyGoal === 1 ? 'day' : 'days'}`}
        onLess={() => step(-1)} onMore={() => step(1)}
      />
      <Row title="Weight unit" right={<Units unit={unit} onChoose={(chosen) => change('unit', chosen)} />} />
    </RowCard>
  );
}
