import type { LocationFix } from '../types';

export const T0 = 1_750_000_000_000;
const M_PER_DEG_LAT = 111_320;

/** Moves a point north by `metres`. */
export const north = (lat: number, metres: number) => lat + metres / M_PER_DEG_LAT;

export interface TrackOptions {
  startLat?: number;
  lng?: number;
  startT?: number;
  /** Seconds between fixes. */
  dt?: number;
  acc?: number;
  /** Report the device speed (m/s) on each fix. */
  withSpeed?: boolean;
}

/** A straight track heading north at `speedMps` for `seconds`. */
export function straight(speedMps: number, seconds: number, o: TrackOptions = {}): LocationFix[] {
  const dt = o.dt ?? 1;
  const out: LocationFix[] = [];
  let lat = o.startLat ?? 13.05;
  for (let s = 0; s <= seconds; s += dt) {
    const fix: LocationFix = { t: (o.startT ?? T0) + s * 1000, lat, lng: o.lng ?? 80.25, acc: o.acc ?? 5 };
    if (o.withSpeed !== false) fix.speed = speedMps;
    out.push(fix);
    lat = north(lat, speedMps * dt);
  }
  return out;
}

/** Standing still with GPS jitter of up to `jitterM` metres. */
export function standing(seconds: number, o: TrackOptions & { jitterM?: number } = {}): LocationFix[] {
  const dt = o.dt ?? 1;
  const out: LocationFix[] = [];
  const base = o.startLat ?? 13.05;
  for (let s = 0; s <= seconds; s += dt) {
    const wobble = (o.jitterM ?? 0) * Math.sin(s * 1.7);
    out.push({ t: (o.startT ?? T0) + s * 1000, lat: north(base, wobble), lng: o.lng ?? 80.25, acc: o.acc ?? 5, speed: 0 });
  }
  return out;
}

export const last = <T,>(list: T[]): T => list[list.length - 1];
