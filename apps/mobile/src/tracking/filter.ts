/**
 * On-device sample filter, used ONLY for what the rider sees live. Raw samples
 * are stored and uploaded untouched; the server recomputes everything.
 *
 * Rejects: invalid / inaccurate fixes, duplicates and out-of-order fixes, and
 * impossible jumps (spikes). Classifies the rest as `moving` or `stationary`,
 * where small displacement at low speed is treated as drift and adds no distance.
 */
import { distanceM, isValidCoord } from './geo';
import type { TrackingProfile } from './profiles';
import type { RawSample } from './types';

export type RejectReason = 'invalid' | 'paused' | 'accuracy' | 'duplicate' | 'outOfOrder' | 'spike';

export interface FilterState {
  /** Last accepted fix that counted as a position (movement anchor). */
  anchor: { t: number; lat: number; lng: number } | null;
  /** Time of the last accepted fix (moving or stationary). */
  lastT: number;
  moving: boolean;
  /** Consecutive spike rejections; a persistent "spike" is a real relocation (tunnel, signal gap). */
  spikes: number;
}

export type FilterResult =
  | { ok: false; reason: RejectReason }
  | {
      ok: true;
      kind: 'moving' | 'stationary';
      /** Metres added to the track by this fix (0 when stationary or after a gap). */
      deltaM: number;
      /** Seconds since the previous accepted fix (0 for the first). */
      dtSec: number;
      /** Seconds of movement to credit for this fix. */
      movingSec: number;
      /** Best speed estimate for this fix in m/s: the device's when present, else derived. */
      speedMps: number;
      /** True when the position jumped after a signal gap; no distance is credited. */
      gap: boolean;
    };

export const createFilterState = (): FilterState => ({ anchor: null, lastT: 0, moving: false, spikes: 0 });

/** Forget the anchor (after a pause) so no distance is credited across the break. */
export const resetAnchor = (s: FilterState): FilterState => ({ ...s, anchor: null, moving: false, spikes: 0 });

const SPIKES_BEFORE_RELOCATE = 3;

export function filterSample(state: FilterState, s: RawSample, p: TrackingProfile): { state: FilterState; result: FilterResult } {
  const reject = (reason: RejectReason, next: FilterState = state) => ({ state: next, result: { ok: false as const, reason } });

  if (!isValidCoord(s.lat, s.lng) || !Number.isFinite(s.t) || s.t <= 0) return reject('invalid');
  if (s.paused) return reject('paused');
  if (s.acc !== undefined && (s.acc < 0 || s.acc > p.maxAccuracyM)) return reject('accuracy');
  if (state.lastT && s.t === state.lastT) return reject('duplicate');
  if (state.lastT && s.t < state.lastT) return reject('outOfOrder');

  const deviceSpeed = s.speed !== undefined && s.speed >= 0 ? s.speed : undefined;

  if (!state.anchor) {
    const moving = (deviceSpeed ?? 0) >= p.movingEnterMps;
    return {
      state: { anchor: { t: s.t, lat: s.lat, lng: s.lng }, lastT: s.t, moving, spikes: 0 },
      result: { ok: true, kind: moving ? 'moving' : 'stationary', deltaM: 0, dtSec: state.lastT ? (s.t - state.lastT) / 1000 : 0, movingSec: 0, speedMps: deviceSpeed ?? 0, gap: false },
    };
  }

  const dtSec = (s.t - state.lastT) / 1000;
  const anchorDt = Math.max(0.001, (s.t - state.anchor.t) / 1000);
  const d = distanceM(state.anchor.lat, state.anchor.lng, s.lat, s.lng);
  const implied = d / anchorDt;

  if (implied > p.maxSpeedMps) {
    const spikes = state.spikes + 1;
    if (spikes < SPIKES_BEFORE_RELOCATE) return reject('spike', { ...state, spikes });
    // The "impossible" position has persisted: accept it as the new anchor without crediting the jump.
    return {
      state: { anchor: { t: s.t, lat: s.lat, lng: s.lng }, lastT: s.t, moving: state.moving, spikes: 0 },
      result: { ok: true, kind: 'stationary', deltaM: 0, dtSec, movingSec: 0, speedMps: deviceSpeed ?? 0, gap: true },
    };
  }

  // Drift suppression: the displacement must exceed both the type's minimum and
  // (half of) the reported accuracy radius before it counts as movement.
  const noise = Math.max(p.minMoveM, (s.acc ?? 0) * 0.5);
  const speed = deviceSpeed ?? implied;
  const threshold = state.moving ? p.movingExitMps : p.movingEnterMps;
  const displaced = d >= noise;
  const fastEnough = speed >= threshold;

  if (displaced && fastEnough) {
    return {
      state: { anchor: { t: s.t, lat: s.lat, lng: s.lng }, lastT: s.t, moving: true, spikes: 0 },
      // While already moving, the whole interval since the anchor was movement
      // (fixes in between were simply inside the noise radius).
      result: { ok: true, kind: 'moving', deltaM: d, dtSec, movingSec: state.moving ? anchorDt : dtSec, speedMps: speed, gap: false },
    };
  }
  if (state.moving && fastEnough) {
    // Still moving, but not far enough from the anchor yet to credit distance. Time is credited on the next displaced fix.
    return {
      state: { ...state, lastT: s.t, spikes: 0 },
      result: { ok: true, kind: 'moving', deltaM: 0, dtSec, movingSec: 0, speedMps: speed, gap: false },
    };
  }
  // Stationary: keep the anchor so slow creep inside the noise radius never accumulates distance.
  // Re-time the anchor so a later departure does not count the standstill as movement.
  return {
    state: { anchor: { ...state.anchor, t: s.t }, lastT: s.t, moving: false, spikes: 0 },
    result: { ok: true, kind: 'stationary', deltaM: 0, dtSec, movingSec: 0, speedMps: deviceSpeed !== undefined ? Math.min(deviceSpeed, speed) : 0, gap: false },
  };
}
