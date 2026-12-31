export interface Place { lat: number; lon: number }

export const GYM_RADIUS_M = 200;
const EARTH_RADIUS_M = 6_371_000;
const HOUR = 3_600_000;
const SAME_VISIT = 3 * HOUR;
export const STALE_AFTER = 2 * HOUR;
/** How long before Start an arrival still counts for a workout. */
export const BEFORE_START = 3 * HOUR;

/** Great-circle distance in metres, by the haversine formula. */
export function distanceM(a: Place, b: Place): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const h = Math.sin(radians(b.lat - a.lat) / 2) ** 2
    + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lon - a.lon) / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** The closest gym within the radius, or null. A tie goes to the one listed first. */
export function nearestGym(
  at: Place, gyms: { id: string; place: Place | null }[], radiusM = GYM_RADIUS_M,
): string | null {
  let nearest: { id: string; metres: number } | null = null;
  for (const { id, place } of gyms) {
    if (!place) continue;
    const metres = distanceM(at, place);
    if (metres <= radiusM && (!nearest || metres < nearest.metres)) nearest = { id, metres };
  }
  return nearest?.id ?? null;
}

/** Whether being at a gym now is a new visit, given the last recorded arrival. */
export function isNewArrival(last: { gymId: string; at: number } | null, gymId: string, now: number): boolean {
  return !last || last.gymId !== gymId || now - last.at >= SAME_VISIT;
}

/** How to close a workout that was never ended, or null while it may still be going on. */
export function closeStale(
  w: { startedAt: number; lastSetAt: number | null }, now: number,
): { endedAt: number; empty: boolean } | null {
  const endedAt = w.lastSetAt ?? w.startedAt;
  if (now - endedAt < STALE_AFTER) return null;
  return { endedAt, empty: w.lastSetAt === null };
}
