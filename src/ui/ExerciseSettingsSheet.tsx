import { Sheet } from './Sheet';
import { Text } from './Text';

/** Holds the place of the settings, which are not built yet. */
export function ExerciseSettingsSheet({ title, open, onClose }: { title: string; open: boolean; onClose(): void }) {
  return (
    <Sheet title={title} open={open} onClose={onClose}>
      <Text colour="quiet">The settings are not ready yet.</Text>
    </Sheet>
  );
}
