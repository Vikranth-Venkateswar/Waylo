import { haversineM, type LatLng } from '../../../common/geo/geo.js';
import type { PrivacyZoneInput } from './types.js';

export interface PrivacyOptions {
  /** Hide this many metres at the start and at the end of the route. */
  hideEndsM: number;
  zones: PrivacyZoneInput[];
}

export const insideAnyZone = (p: LatLng, zones: PrivacyZoneInput[]) =>
  zones.some((z) => haversineM(p, { latitude: z.lat, longitude: z.lng }) <= z.radiusM);

/**
 * Which points of a route other people may see. A point is hidden when it is
 * within `hideEndsM` (measured along the route) of the start or the end, or
 * inside any of the owner's privacy zones.
 *
 * `distancesM` is the cumulative distance per point. A route no longer than
 * the two hidden ends combined is hidden entirely.
 */
export function visibilityMask(path: LatLng[], distancesM: number[], options: PrivacyOptions): boolean[] {
  const total = distancesM[distancesM.length - 1] ?? 0;
  const ends = Math.max(0, options.hideEndsM);
  return path.map((p, i) => {
    const d = distancesM[i] ?? 0;
    if (ends > 0 && (d < ends || total - d < ends)) return false;
    return !insideAnyZone(p, options.zones);
  });
}

/** Keeps only the entries whose mask is true. */
export function applyMask<T>(values: T[], mask: boolean[]): T[] {
  return values.filter((_, i) => mask[i]);
}

/** Cumulative distance along a plain path (used when only a polyline is available). */
export function cumulativeDistances(path: LatLng[]): number[] {
  const out: number[] = new Array(path.length);
  let acc = 0;
  for (let i = 0; i < path.length; i++) {
    if (i > 0) acc += haversineM(path[i - 1]!, path[i]!);
    out[i] = acc;
  }
  return out;
}

/**
 * Whether a place on the route (a stop, a photo) must be hidden from other
 * people: inside a zone, or within the hidden start / end stretch.
 */
export function isPlaceHidden(place: LatLng & { distanceFromStartM: number }, totalDistanceM: number, options: PrivacyOptions): boolean {
  const ends = Math.max(0, options.hideEndsM);
  if (ends > 0 && (place.distanceFromStartM < ends || totalDistanceM - place.distanceFromStartM < ends)) return true;
  return insideAnyZone(place, options.zones);
}
