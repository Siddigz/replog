import { settings } from '../view/settings';
import { useAhead } from './ahead';
import { useApp } from './app';
import { Row, RowCard } from './Card';
import { useLive } from './live';
import { StepRow } from './Stepper';
import { Units } from './Units';

/** The part of Settings about workouts. `onFailed` is for a change that was not saved. */
export function WorkoutSettings({ onFailed }: { onFailed(): void }) {
  const app = useApp();
  const { get } = settings(app.store);
  const { value } = useLive(async () => ({ weeklyGoal: await get('weeklyGoal'), unit: await get('unit') }));
  const { shown, change } = useAhead(value, onFailed);
  if (!shown) return null;

  const { weeklyGoal, unit } = shown;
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
