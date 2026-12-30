import type { Page } from '../../modules/phone';
import { openPage, readPermissions } from '../device/permissions';
import { Row, RowCard } from './Card';
import { useLive } from './live';

const ROWS: { page: Page; title: string; detail: string }[] = [
  { page: 'notifications', title: 'Notifications', detail: 'For the rest countdown and reminders' },
  { page: 'location', title: 'Precise location', detail: 'To choose the gym you are at' },
  { page: 'updates', title: 'Installing updates', detail: 'For new versions of RepLog' },
  { page: 'battery', title: 'Unrestricted battery', detail: 'So that reminders come on time' },
];

/** What Android allows, read again when the app comes back. Each row opens Android's own page. */
export function PermissionsCard() {
  const { value } = useLive(readPermissions);
  return (
    <RowCard>
      {ROWS.map(({ page, title, detail }) => (
        <Row
          key={page} title={title} detail={detail} value={value ? (value[page] ? 'Allowed' : 'Not allowed') : undefined}
          onPress={() => openPage(page)}
        />
      ))}
    </RowCard>
  );
}
