import { Location, LocationAccuracy, LocationProvider } from 'expo-location/next';
import type { LocationPermissionResponse } from 'expo-location/next';
import { AppState } from 'react-native';
import type { Reading } from '../view/arrival';

// Android's own location service, which needs nothing from Google and does not go online itself.
Location.setLocationProvider(LocationProvider.Android());

const WAIT_S = 20;

/** Without a new one in time, it can be an old one. */
async function read(): Promise<Reading | null> {
  const position = await Location.getPosition({ timeout: WAIT_S });
  if (!position) return null;
  const { coordinates: { latitude: lat, longitude: lon }, horizontalAccuracy: accuracy, timestamp: at } = position;
  return { lat, lon, accuracy, at };
}

/** Where the phone is, while the app is on screen. Null when that is not allowed or not known. It never asks. */
export async function readLocation(): Promise<Reading | null> {
  if (await whyNoLocation() || AppState.currentState !== 'active') return null;
  const reading = await read();
  return AppState.currentState === 'active' ? reading : null;
}

export type NoLocation = 'refused' | 'approximate' | 'off' | 'unknown';

function inTheWay({ granted, accuracy }: LocationPermissionResponse): NoLocation | null {
  if (!granted) return 'refused';
  if (accuracy !== LocationAccuracy.FULL) return 'approximate';
  return Location.hasLocationServicesEnabled() ? null : 'off';
}

/** Why the location cannot be read now, or null when it can. It never asks. */
export const whyNoLocation = async (): Promise<NoLocation | null> => inTheWay(await Location.getForegroundPermissions());

/** Where the phone is, after asking for permission if there is none yet. */
export const askLocation = async (): Promise<Reading | NoLocation> =>
  inTheWay(await Location.requestForegroundPermissions()) ?? await read() ?? 'unknown';
