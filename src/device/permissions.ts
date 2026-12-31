// What Android allows the app. Nothing here asks for anything, except that `openPage` for the battery opens Android's question.
import phone from '../../modules/phone';
import type { Page } from '../../modules/phone';
import { noticeState, readEach } from '../view/permissions';
import { whyNoLocation } from './location';
import { isAllowed } from './updates';

export const readPermissions = () => readEach({
  notifications: () => phone && noticeState(phone.hasNotifications(), phone.silencedKinds()),
  location: async () => {
    const why = await whyNoLocation();
    // Without the precise one no gym is found.
    return why === 'off' ? 'off' : why !== 'refused' && why !== 'approximate';
  },
  updates: () => isAllowed(),
  battery: () => phone?.isUnrestricted() ?? null,
});

export const openPage = (page: Page): void => phone?.open(page);
