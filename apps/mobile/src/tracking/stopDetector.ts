/**
 * Live stop detection. Standing still (or shuffling inside a small radius) for
 * at least `minStopSec` raises a "possible stop"; shorter halts such as traffic
 * lights are ignored. Leaving the radius ends the stop.
 */
import { distanceM } from './geo';
import type { TrackingProfile } from './profiles';

export interface StopState {
  /** Where and when the current standstill began; null while travelling. */
  candidate: { lat: number; lng: number; since: number; distanceM: number } | null;
  /** True once this standstill has been reported (or was opened manually). */
  reported: boolean;
}

export type StopEvent =
  | { type: 'detected'; lat: number; lng: number; arrivedAt: number; distanceM: number }
  | { type: 'departed'; arrivedAt: number; departedAt: number };

export interface StopInput {
  t: number;
  lat: number;
  lng: number;
  kind: 'moving' | 'stationary';
  /** Total distance travelled so far. */
  distanceM: number;
}

export const createStopState = (): StopState => ({ candidate: null, reported: false });

/** Opens a stop immediately at a position (manual "Add stop"); it ends when the rider leaves the radius. */
export const openManualStop = (lat: number, lng: number, t: number, distance: number): StopState => ({
  candidate: { lat, lng, since: t, distanceM: distance },
  reported: true,
});

export function feedStop(state: StopState, input: StopInput, p: TrackingProfile): { state: StopState; event: StopEvent | null } {
  const c = state.candidate;
  if (!c) {
    if (input.kind === 'stationary') {
      return { state: { candidate: { lat: input.lat, lng: input.lng, since: input.t, distanceM: input.distanceM }, reported: false }, event: null };
    }
    return { state, event: null };
  }

  const away = distanceM(c.lat, c.lng, input.lat, input.lng) > p.stopRadiusM;
  if (away) {
    const event: StopEvent | null = state.reported ? { type: 'departed', arrivedAt: c.since, departedAt: input.t } : null;
    // A stationary fix far from the old candidate starts a new one straight away.
    const candidate = input.kind === 'stationary' ? { lat: input.lat, lng: input.lng, since: input.t, distanceM: input.distanceM } : null;
    return { state: { candidate, reported: false }, event };
  }

  if (!state.reported && (input.t - c.since) / 1000 >= p.minStopSec) {
    return { state: { candidate: c, reported: true }, event: { type: 'detected', lat: c.lat, lng: c.lng, arrivedAt: c.since, distanceM: c.distanceM } };
  }
  return { state, event: null };
}
