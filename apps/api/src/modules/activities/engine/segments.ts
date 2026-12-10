import type { EngineSegment, EngineSplit, SegmentPlace, SeriesPoint } from './types.js';

/** Index of the last point at or before `t` (0 when `t` precedes the track). */
export function indexAtTime(points: SeriesPoint[], t: number): number {
  let lo = 0;
  let hi = points.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.t <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/**
 * Legs of the journey between consecutive places. `places` is the start,
 * each meaningful stop in time order, then the finish. A leg runs from
 * leaving one place to arriving at the next.
 */
export function buildSegments(points: SeriesPoint[], places: SegmentPlace[]): EngineSegment[] {
  if (points.length < 2 || places.length < 2) return [];
  const out: EngineSegment[] = [];
  for (let k = 1; k < places.length; k++) {
    const from = places[k - 1]!;
    const to = places[k]!;
    const a = points[indexAtTime(points, from.departedAt)]!;
    const b = points[indexAtTime(points, to.arrivedAt)]!;
    if (b.t <= a.t) continue;
    const distanceM = Math.max(0, b.distM - a.distM);
    const durationSec = Math.round(b.activeSec - a.activeSec);
    const movingSec = Math.round(b.movingSec - a.movingSec);
    out.push({
      index: out.length,
      fromName: from.name,
      toName: to.name,
      distanceM,
      durationSec,
      movingSec,
      avgSpeedKmh: durationSec > 0 ? (distanceM / durationSec) * 3.6 : 0,
      startAt: a.t,
      endAt: b.t,
      startSeq: a.seq,
      endSeq: b.seq,
    });
  }
  return out;
}

/**
 * Per-kilometre splits. Boundaries are interpolated between samples, so a
 * split is exactly `splitM` long; the last, partial split is kept when it is
 * at least 50 m.
 */
export function buildSplits(points: SeriesPoint[], altitudeReliable: boolean, splitM = 1000): EngineSplit[] {
  const out: EngineSplit[] = [];
  if (points.length < 2) return out;
  const total = points[points.length - 1]!.distM;
  let boundary = splitM;
  let prev = { active: 0, moving: 0, gain: 0, dist: 0 };
  const push = (at: { active: number; moving: number; gain: number; dist: number }) => {
    const distanceM = at.dist - prev.dist;
    const durationSec = Math.round(at.active - prev.active);
    const movingSec = Math.round(at.moving - prev.moving);
    out.push({
      index: out.length,
      distanceM,
      durationSec,
      movingSec,
      paceSecPerKm: distanceM > 0 ? (movingSec > 0 ? movingSec : durationSec) / (distanceM / 1000) : 0,
      elevationGainM: altitudeReliable ? Math.max(0, at.gain - prev.gain) : null,
    });
    prev = at;
  };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    while (b.distM >= boundary && b.distM > a.distM) {
      const f = (boundary - a.distM) / (b.distM - a.distM);
      push({
        active: a.activeSec + f * (b.activeSec - a.activeSec),
        moving: a.movingSec + f * (b.movingSec - a.movingSec),
        gain: a.gainM + f * (b.gainM - a.gainM),
        dist: boundary,
      });
      boundary += splitM;
    }
  }
  const last = points[points.length - 1]!;
  if (total - prev.dist >= 50) push({ active: last.activeSec, moving: last.movingSec, gain: last.gainM, dist: total });
  return out;
}

/**
 * Fastest time over a continuous `targetM` anywhere in the activity (moving
 * clock), or null when the activity is shorter. Two-pointer scan, O(n).
 */
export function bestEffortSec(points: SeriesPoint[], targetM: number): number | null {
  if (points.length < 2 || points[points.length - 1]!.distM < targetM) return null;
  let best: number | null = null;
  let i = 0;
  for (let j = 1; j < points.length; j++) {
    while (i < j && points[j]!.distM - points[i + 1]!.distM >= targetM) i++;
    const span = points[j]!.distM - points[i]!.distM;
    if (span >= targetM) {
      const sec = (points[j]!.activeSec - points[i]!.activeSec) * (targetM / span);
      if (best === null || sec < best) best = sec;
    }
  }
  return best;
}
