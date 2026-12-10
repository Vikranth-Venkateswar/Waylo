/** Pure geographic helpers shared by the tracking engine, groups and maps code. */

export interface LatLng {
  latitude: number;
  longitude: number;
}

const R = 6_371_008.8; // mean Earth radius in metres
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function pathLengthM(path: LatLng[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += haversineM(path[i - 1]!, path[i]!);
  return total;
}

/** Initial bearing from a to b in degrees, 0..360. */
export function bearingDeg(a: LatLng, b: LatLng): number {
  const y = Math.sin(rad(b.longitude - a.longitude)) * Math.cos(rad(b.latitude));
  const x =
    Math.cos(rad(a.latitude)) * Math.sin(rad(b.latitude)) -
    Math.sin(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.cos(rad(b.longitude - a.longitude));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Google "encoded polyline algorithm" (precision 5 by default). */
export function encodePolyline(path: LatLng[], precision = 5): string {
  const factor = 10 ** precision;
  let out = '';
  let prevLat = 0;
  let prevLng = 0;
  const enc = (v: number) => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    let s = '';
    while (n >= 0x20) {
      s += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
      n >>= 5;
    }
    return s + String.fromCharCode(n + 63);
  };
  for (const p of path) {
    const lat = Math.round(p.latitude * factor);
    const lng = Math.round(p.longitude * factor);
    out += enc(lat - prevLat) + enc(lng - prevLng);
    prevLat = lat;
    prevLng = lng;
  }
  return out;
}

export function decodePolyline(encoded: string, precision = 5): LatLng[] {
  const factor = 10 ** precision;
  const path: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length + 1);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < encoded.length) {
    lat += next();
    lng += next();
    path.push({ latitude: lat / factor, longitude: lng / factor });
  }
  return path;
}

/** Perpendicular distance (metres) from p to the segment a-b, using a local flat projection. */
function segmentDistanceM(p: LatLng, a: LatLng, b: LatLng): number {
  const cos = Math.cos(rad(a.latitude));
  const ax = rad(a.longitude) * cos * R;
  const ay = rad(a.latitude) * R;
  const bx = rad(b.longitude) * cos * R;
  const by = rad(b.latitude) * R;
  const px = rad(p.longitude) * cos * R;
  const py = rad(p.latitude) * R;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Douglas–Peucker simplification. Returns the indexes of the points to keep. */
export function simplifyIndexes(path: LatLng[], toleranceM: number): number[] {
  if (path.length <= 2) return path.map((_, i) => i);
  const keep = new Uint8Array(path.length);
  keep[0] = 1;
  keep[path.length - 1] = 1;
  const stack: [number, number][] = [[0, path.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop()!;
    let maxD = 0;
    let maxI = -1;
    for (let i = start + 1; i < end; i++) {
      const d = segmentDistanceM(path[i]!, path[start]!, path[end]!);
      if (d > maxD) {
        maxD = d;
        maxI = i;
      }
    }
    if (maxI !== -1 && maxD > toleranceM) {
      keep[maxI] = 1;
      stack.push([start, maxI], [maxI, end]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < keep.length; i++) if (keep[i]) out.push(i);
  return out;
}

export function simplifyPath(path: LatLng[], toleranceM: number): LatLng[] {
  return simplifyIndexes(path, toleranceM).map((i) => path[i]!);
}

/** WKT for PostGIS: `ST_GeomFromText($1, 4326)`. Null when fewer than two points. */
export function toLineStringWkt(path: LatLng[]): string | null {
  if (path.length < 2) return null;
  return `LINESTRING(${path.map((p) => `${p.longitude} ${p.latitude}`).join(',')})`;
}

/**
 * Position of a point along a path: the fraction 0..1 of the path length at
 * the closest vertex-to-vertex segment, and the distance from the path.
 */
export function progressAlong(path: LatLng[], p: LatLng): { progress: number; distanceAlongM: number; offRouteM: number } {
  if (path.length < 2) return { progress: 0, distanceAlongM: 0, offRouteM: path[0] ? haversineM(path[0], p) : 0 };
  let best = Infinity;
  let bestAlong = 0;
  let acc = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const segLen = haversineM(a, b);
    const d = segmentDistanceM(p, a, b);
    if (d < best) {
      best = d;
      const da = haversineM(a, p);
      bestAlong = acc + Math.min(segLen, Math.sqrt(Math.max(0, da * da - d * d)));
    }
    acc += segLen;
  }
  return { progress: acc === 0 ? 0 : Math.min(1, bestAlong / acc), distanceAlongM: bestAlong, offRouteM: best };
}
