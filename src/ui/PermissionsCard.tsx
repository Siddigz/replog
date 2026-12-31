import type { Page } from '../../modules/phone';
import { openPage, readPermissions } from '../device/permissions';
import { permissionText } from '../view/permissions';
import { Row, RowCard } from './Card';
import { useLive } from './live';

const ROWS: { page: Exclude<Page, 'sleep'>; title: string; detail: string }[] = [
  { page: 'notifications', title: 'Notifications', detail: 'For rest and reminders' },
  { page: 'location', title: 'Precise location', detail: 'To choose the gym you are at' },
  { page: 'updates', title: 'Installing updates', detail: 'For new versions of RepLog' },
  { page: 'battery', title: 'Unrestricted battery', detail: 'For reminders on time' },
];

/** What Android allows, read again when the app comes back. Each row opens Android's own page, or its question about the battery. */
export function PermissionsCard() {
  const { value } = useLive(readPermissions);
  return (
    <RowCard>
      {ROWS.map(({ page, title, detail }) => (
        <Row
          key={page} title={title} detail={detail} value={permissionText(value?.[page])}
          onPress={() => openPage(page)}
        />
      ))}
    </RowCard>
  );
}
