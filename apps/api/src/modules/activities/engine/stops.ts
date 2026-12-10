import { haversineM } from '../../../common/geo/geo.js';
import type { DetectedStop, SeriesPoint, TypeProfile } from './types.js';

export interface StopOptions {
  /** Override the profile's minimum stop duration. */
  minStopSec?: number;
  radiusM?: number;
}

/**
 * Stay-point detection. A stop is a period during which every fix stays
 * within `stopRadiusM` of where the period began, lasting at least
 * `minStopSec`. Duration is measured by the clock, not by counting samples,
 * because phones deliver few or no fixes while stationary.
 *
 * Deliberately not stops:
 * - halts shorter than `minStopSec` (traffic signals, junctions, a breather);
 * - idling before setting off and after arriving (the journey's own ends);
 * - anything spanning a pause (the user said they were not recording).
 */
export function detectStops(points: SeriesPoint[], profile: TypeProfile, options: StopOptions = {}): DetectedStop[] {
  const minStopSec = options.minStopSec ?? profile.minStopSec;
  const radius = options.radiusM ?? profile.stopRadiusM;
  const stops: DetectedStop[] = [];
  const total = points[points.length - 1]?.distM ?? 0;
  let i = 0;
  while (i < points.length - 1) {
    const start = points[i]!;
    let j = i + 1;
    let sumLat = start.lat;
    let sumLng = start.lng;
    while (j < points.length) {
      const p = points[j]!;
      if (p.resumed) break; // never span a pause
      if (haversineM({ latitude: start.lat, longitude: start.lng }, { latitude: p.lat, longitude: p.lng }) > radius) break;
      sumLat += p.lat;
      sumLng += p.lng;
      j++;
    }
    let end = points[j - 1]!;
    let durationSec = (end.t - start.t) / 1000;
    const n = j - i;
    // Phones often deliver no fixes at all while stationary. A long silence followed by a
    // fix that implies almost no movement is a stop at the last known position.
    const next = points[j];
    let silent = false;
    if (n === 1 && next && !next.resumed) {
      const gapSec = (next.t - start.t) / 1000;
      if (gapSec >= minStopSec && (next.distM - start.distM) / gapSec <= profile.movingExitMps) {
        silent = true;
        durationSec = gapSec;
        end = { ...start, t: next.t };
      }
    }
    // The user must also have been slow: looping inside the radius at speed is not a stop.
    const slow = n < 2 || (end.distM - start.distM) / Math.max(1, durationSec) <= profile.movingEnterMps;
    if ((n >= 2 || silent) && durationSec >= minStopSec && slow) {
      const atStart = start.distM < radius;
      const atEnd = total - end.distM < radius && j >= points.length;
      if (!atStart && !atEnd) {
        stops.push({
          lat: sumLat / n,
          lng: sumLng / n,
          arrivedAt: start.t,
          departedAt: end.t,
          durationSec: Math.round(durationSec),
          distanceFromStartM: start.distM,
          pointSeq: start.seq,
        });
      }
      i = silent ? i + 1 : j;
    } else {
      i++;
    }
  }
  return stops;
}
