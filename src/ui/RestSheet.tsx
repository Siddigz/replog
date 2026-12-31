import type { GroupRest } from '../core/groups';
import { agoText, capital } from '../view/names';
import { Row } from './Card';
import { Sheet } from './Sheet';

/** The muscles of one plate, one by one. `rest` stays given while the sheet closes. */
export function RestSheet({ rest, open, onClose }: { rest: GroupRest | null; open: boolean; onClose(): void }) {
  return (
    <Sheet name="rest" title={rest?.group ?? ''} subtitle="When each muscle was last trained" open={open} onClose={onClose}>
      {rest?.muscles.map(({ muscle, days }) => <Row key={muscle} title={capital(muscle)} value={agoText(days, 'Not trained yet')} />)}
    </Sheet>
  );
}
