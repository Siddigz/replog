import { Picture } from './Picture';
import { Sheet } from './Sheet';

interface PictureSheetProps { exerciseId: string; title: string; muscles: string; open: boolean; onClose(): void }

export function PictureSheet({ exerciseId, title, muscles, open, onClose }: PictureSheetProps) {
  return (
    <Sheet name="picture" title={title} subtitle={muscles || undefined} open={open} onClose={onClose}>
      <Picture exerciseId={exerciseId} />
    </Sheet>
  );
}
