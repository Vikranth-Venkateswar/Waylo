/**
 * Live statistics shown while recording. A pure reducer over accepted fixes.
 * These numbers are provisional: the server recomputes the final ones from the
 * raw samples when the activity is finished.
 */
import type { LatLng } from '../types/models';
import type { FilterResult } from './filter';
import type { TrackingProfile } from './profiles';
import type { LocalActivity, RawSample } from './types';

/** Altitude is only trusted when the device reports a vertical accuracy at least this good. */
export const MAX_ALTITUDE_ACCURACY_M = 15;
/** Vertical change must exceed this before it counts (suppresses barometer / GPS jitter). */
export const ELEVATION_HYSTERESIS_M = 3;
/** Speeds from fixes less accurate than this never set the max speed. */
const MAX_SPEED_ACCURACY_M = 25;

export interface LiveStats {
  distanceM: number;
  movingSec: number;
  /** Latest speed in m/s (0 when stationary). */
  currentSpeedMps: number;
  /** Highest speed sustained over three consecutive accurate fixes. */
  maxSpeedMps: number;
  elevationGainM: number;
  elevationLossM: number;
  /** False until at least one fix carried usable altitude: show "—", never 0 m. */
  hasElevation: boolean;
  elevationRefM: number | null;
  recentSpeeds: number[];
  /** Accepted positions, for drawing the trail. */
  trail: LatLng[];
  position: LatLng | null;
  /** Horizontal accuracy of the latest fix from the device (even a rejected one), or null. */
  accuracyM: number | null;
  lastFixAt: number | null;
  accepted: number;
  rejected: number;
}

export const createLiveStats = (): LiveStats => ({
  distanceM: 0,
  movingSec: 0,
  currentSpeedMps: 0,
  maxSpeedMps: 0,
  elevationGainM: 0,
  elevationLossM: 0,
  hasElevation: false,
  elevationRefM: null,
  recentSpeeds: [],
  trail: [],
  position: null,
  accuracyM: null,
  lastFixAt: null,
  accepted: 0,
  rejected: 0,
});

const median3 = (v: number[]) => [...v].sort((a, b) => a - b)[1];

/**
 * Applies one fix. Mutates `trail` in place (it can hold tens of thousands of
 * points) and returns a new stats object.
 */
export function applyFix(stats: LiveStats, sample: RawSample, result: FilterResult, profile: TrackingProfile): LiveStats {
  const next: LiveStats = { ...stats, accuracyM: sample.acc ?? stats.accuracyM, lastFixAt: Math.max(stats.lastFixAt ?? 0, sample.t) };
  if (!result.ok) {
    if (result.reason !== 'paused') next.rejected = stats.rejected + 1;
    return next;
  }
  next.accepted = stats.accepted + 1;
  next.position = { latitude: sample.lat, longitude: sample.lng };

  if (result.kind === 'moving') {
    next.distanceM = stats.distanceM + result.deltaM;
    next.movingSec = stats.movingSec + result.movingSec;
    next.currentSpeedMps = result.speedMps;
    if (result.deltaM > 0 || stats.trail.length === 0) stats.trail.push(next.position);

    const accurate = sample.acc === undefined || sample.acc <= MAX_SPEED_ACCURACY_M;
    if (accurate && result.speedMps <= profile.maxSpeedMps) {
      const recent = [...stats.recentSpeeds, result.speedMps].slice(-3);
      next.recentSpeeds = recent;
      if (recent.length === 3) next.maxSpeedMps = Math.max(stats.maxSpeedMps, median3(recent));
    }
  } else {
    next.currentSpeedMps = 0;
    next.recentSpeeds = [];
    if (stats.trail.length === 0 || result.gap) stats.trail.push(next.position);
  }

  // Elevation: only from fixes whose vertical accuracy is known and good enough.
  if (sample.alt !== undefined && sample.altAcc !== undefined && sample.altAcc > 0 && sample.altAcc <= MAX_ALTITUDE_ACCURACY_M) {
    next.hasElevation = true;
    if (stats.elevationRefM === null) {
      next.elevationRefM = sample.alt;
    } else {
      const d = sample.alt - stats.elevationRefM;
      if (d >= ELEVATION_HYSTERESIS_M) {
        next.elevationGainM = stats.elevationGainM + d;
        next.elevationRefM = sample.alt;
      } else if (d <= -ELEVATION_HYSTERESIS_M) {
        next.elevationLossM = stats.elevationLossM - d;
        next.elevationRefM = sample.alt;
      }
    }
  }
  return next;
}

/** Seconds spent paused up to `now`. */
export function pausedSec(a: Pick<LocalActivity, 'pauses' | 'endedAt'>, now: number): number {
  const end = a.endedAt ?? now;
  let ms = 0;
  for (const [from, to] of a.pauses) ms += Math.max(0, Math.min(to ?? end, end) - from);
  return ms / 1000;
}

/** Active time: wall-clock since the start minus paused time. Survives app restarts because it is derived from timestamps. */
export function elapsedSec(a: Pick<LocalActivity, 'startedAt' | 'endedAt' | 'pauses'>, now: number): number {
  if (!a.startedAt) return 0;
  const end = a.endedAt ?? now;
  return Math.max(0, (end - a.startedAt) / 1000 - pausedSec(a, now));
}

export interface DerivedStats {
  distanceKm: number;
  elapsedSec: number;
  movingSec: number;
  stoppedSec: number;
  currentSpeedKmh: number;
  avgSpeedKmh: number;
  movingAvgSpeedKmh: number;
  maxSpeedKmh: number;
  /** Seconds per km; null when not moving (or for vehicle activities). */
  paceSecPerKm: number | null;
}

const kmh = (mps: number) => mps * 3.6;

export function deriveStats(stats: LiveStats, a: Pick<LocalActivity, 'startedAt' | 'endedAt' | 'pauses'>, now: number, profile: TrackingProfile): DerivedStats {
  const elapsed = elapsedSec(a, now);
  const moving = Math.min(stats.movingSec, elapsed);
  const distanceKm = stats.distanceM / 1000;
  const movingAvg = moving > 0 ? (distanceKm / moving) * 3600 : 0;
  return {
    distanceKm,
    elapsedSec: Math.floor(elapsed),
    movingSec: Math.floor(moving),
    stoppedSec: Math.max(0, Math.floor(elapsed - moving)),
    currentSpeedKmh: kmh(stats.currentSpeedMps),
    avgSpeedKmh: elapsed > 0 ? (distanceKm / elapsed) * 3600 : 0,
    movingAvgSpeedKmh: movingAvg,
    maxSpeedKmh: kmh(stats.maxSpeedMps),
    paceSecPerKm: profile.pace && stats.currentSpeedMps > 0.3 ? 1000 / stats.currentSpeedMps : null,
  };
}
