// What Android allows the app. Nothing here asks for anything.
import phone from '../../modules/phone';
import type { Page } from '../../modules/phone';
import { whyNoLocation } from './location';
import { isAllowed } from './updates';

export interface Permissions { notifications: boolean; location: boolean; updates: boolean; battery: boolean }

export async function readPermissions(): Promise<Permissions> {
  const why = await whyNoLocation();
  return {
    notifications: phone.hasNotifications(),
    // Without the precise one no gym is found. A location that is switched off for all apps is another matter.
    location: why !== 'refused' && why !== 'approximate',
    updates: isAllowed(),
    battery: phone.isUnrestricted(),
  };
}

export const openPage = (page: Page): void => phone.open(page);
