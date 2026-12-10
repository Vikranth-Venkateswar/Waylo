import { simplifyIndexes } from '../../../common/geo/geo.js';
import type { EngineTrack, SeriesPoint } from './types.js';

/**
 * Down-samples the series for charts and replay: shape-preserving points
 * (Douglas–Peucker with a growing tolerance) plus evenly spaced points in
 * time, so both the map line and the speed / elevation charts stay faithful.
 */
export function buildTrack(points: SeriesPoint[], altitudeReliable: boolean, maxPoints = 600): EngineTrack {
  const empty: EngineTrack = { path: [], seqs: [], timeOffsetsSec: [], speedsKmh: [], elevationsM: [], distancesM: [] };
  if (points.length === 0) return empty;
  const path = points.map((p) => ({ latitude: p.lat, longitude: p.lng }));
  const keep = new Set<number>();
  const shapeBudget = Math.floor(maxPoints * 0.65);
  let shape = points.map((_, i) => i);
  if (points.length > shapeBudget) {
    for (let tol = 2; tol <= 4096; tol *= 2) {
      shape = simplifyIndexes(path, tol);
      if (shape.length <= shapeBudget) break;
    }
    if (shape.length > shapeBudget) {
      const step = shape.length / shapeBudget;
      shape = Array.from({ length: shapeBudget }, (_, k) => shape[Math.floor(k * step)]!);
    }
  }
  for (const i of shape) keep.add(i);
  const evenBudget = Math.max(2, maxPoints - keep.size);
  if (points.length > keep.size) {
    const step = Math.max(1, (points.length - 1) / (evenBudget - 1));
    for (let k = 0; k < evenBudget; k++) keep.add(Math.min(points.length - 1, Math.round(k * step)));
  }
  // A resumed run must keep its first point so replay never draws through a pause wrongly.
  points.forEach((p, i) => {
    if (p.resumed && keep.size < maxPoints + 50) keep.add(i);
  });
  keep.add(0);
  keep.add(points.length - 1);
  const idx = [...keep].sort((a, b) => a - b);
  const t0 = points[0]!.t;
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return {
    path: idx.map((i) => path[i]!),
    seqs: idx.map((i) => points[i]!.seq),
    timeOffsetsSec: idx.map((i) => Math.round((points[i]!.t - t0) / 1000)),
    speedsKmh: idx.map((i) => r1(points[i]!.speedKmh)),
    elevationsM: altitudeReliable ? idx.map((i) => r1(points[i]!.altM ?? 0)) : [],
    distancesM: idx.map((i) => r1(points[i]!.distM)),
  };
}
