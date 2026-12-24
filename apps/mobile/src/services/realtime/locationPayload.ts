import type * as Location from 'expo-location';
import type { LocationPayload } from '../http/groups';

/** A device reading as the server expects it. Only values the device reported are included. */
export function toPayload(l: Location.LocationObject): LocationPayload {
  const c = l.coords;
  const p: LocationPayload = { latitude: c.latitude, longitude: c.longitude, recordedAt: new Date(l.timestamp).toISOString() };
  // Android reports 0 / iOS reports -1 when a value is unknown: those are left out.
  if (typeof c.speed === 'number' && c.speed >= 0 && c.speed <= 150) p.speedMps = c.speed;
  if (typeof c.heading === 'number' && c.heading >= 0 && c.heading <= 360) p.headingDeg = c.heading;
  if (typeof c.accuracy === 'number' && c.accuracy >= 0 && c.accuracy <= 10000) p.accuracyM = c.accuracy;
  return p;
}
