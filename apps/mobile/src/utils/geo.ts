import type { LatLng } from '../types/models';

const R = 6371;
const toRad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in kilometres. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function lerpCoord(a: LatLng, b: LatLng, t: number): LatLng {
  return {
    latitude: a.latitude + (b.latitude - a.latitude) * t,
    longitude: a.longitude + (b.longitude - a.longitude) * t,
  };
}

/** Cumulative geometric distance (km) at each route point. */
export function cumulativeKm(route: LatLng[]): number[] {
  const out: number[] = [0];
  for (let i = 1; i < route.length; i++) out.push(out[i - 1] + haversineKm(route[i - 1], route[i]));
  return out;
}

export function routeLengthKm(route: LatLng[]): number {
  let d = 0;
  for (let i = 1; i < route.length; i++) d += haversineKm(route[i - 1], route[i]);
  return d;
}

/** Position at a fractional progress (0..1 by point index) along a route. */
export function pointAtProgress(route: LatLng[], progress: number): LatLng {
  if (route.length === 0) return { latitude: 0, longitude: 0 };
  const p = Math.max(0, Math.min(1, progress)) * (route.length - 1);
  const i = Math.floor(p);
  if (i >= route.length - 1) return route[route.length - 1];
  return lerpCoord(route[i], route[i + 1], p - i);
}

/** The part of a route travelled so far, ending exactly at `progress`. */
export function sliceRoute(route: LatLng[], progress: number): LatLng[] {
  if (route.length === 0) return [];
  const p = Math.max(0, Math.min(1, progress)) * (route.length - 1);
  const i = Math.floor(p);
  const out = route.slice(0, i + 1);
  if (i < route.length - 1 && p - i > 0.001) out.push(lerpCoord(route[i], route[i + 1], p - i));
  return out;
}

/** Evenly thin a route to at most `max` points (keeps first and last). */
export function downsample(route: LatLng[], max: number): LatLng[] {
  if (route.length <= max) return route;
  const out: LatLng[] = [];
  const step = (route.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(route[Math.round(i * step)]);
  return out;
}

export interface Bounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export function boundsOf(coords: LatLng[]): Bounds | null {
  if (coords.length === 0) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const c of coords) {
    if (c.latitude < minLat) minLat = c.latitude;
    if (c.latitude > maxLat) maxLat = c.latitude;
    if (c.longitude < minLng) minLng = c.longitude;
    if (c.longitude > maxLng) maxLng = c.longitude;
  }
  return { minLat, maxLat, minLng, maxLng };
}

/** Offset a coordinate by metres north / east (small distances). */
export function offsetCoord(c: LatLng, northM: number, eastM: number): LatLng {
  return {
    latitude: c.latitude + northM / 111320,
    longitude: c.longitude + eastM / (111320 * Math.cos(toRad(c.latitude))),
  };
}

/** Deterministic PRNG so demo data is identical on every launch. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stable hash of two integers to 0..1. */
export function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return ((h >>> 0) % 100000) / 100000;
}
