/**
 * Map tiles: OpenFreeMap (https://openfreemap.org), free, no API key, OpenStreetMap data.
 *
 * Pure TypeScript (no native imports) so the tile maths can be unit tested.
 *
 * OpenFreeMap's terms allow offline downloads when each download is started by
 * the user and stays within 3,000 tiles and 50 MB, with MapLibre Native's
 * default download settings and a User-Agent that identifies the app. Longer
 * routes are therefore split into sections the rider downloads one by one.
 */
import type { LatLng } from '../../types/models';

export const MAP_STYLE = {
  light: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;
export const TILE_HOST = 'tiles.openfreemap.org';

/** OpenFreeMap allows 3,000 tiles / 50 MB per download; dense city tiles can be large, so stay well under both. */
export const MAX_TILES_PER_DOWNLOAD = 1_500;
/** Zoom range saved for offline use: whole-country overview down to street level. */
export const OFFLINE_MIN_ZOOM = 0;
export const OFFLINE_MAX_ZOOM = 14;
/** Extra margin around the route, in km, so a short detour stays on the saved map. */
export const ROUTE_MARGIN_KM = 4;

export type Bounds = [west: number, south: number, east: number, north: number];

const clampLat = (lat: number) => Math.max(-85.0511, Math.min(85.0511, lat));
const lngToX = (lng: number, z: number) => Math.floor(((lng + 180) / 360) * 2 ** z);
const latToY = (lat: number, z: number) => {
  const r = (clampLat(lat) * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

/** Number of map tiles covering `b` for every zoom from minZoom to maxZoom (what MapLibre downloads). */
export function tileCount(b: Bounds, minZoom = OFFLINE_MIN_ZOOM, maxZoom = OFFLINE_MAX_ZOOM): number {
  let n = 0;
  for (let z = minZoom; z <= maxZoom; z++) {
    const max = 2 ** z - 1;
    const x0 = Math.max(0, Math.min(max, lngToX(b[0], z)));
    const x1 = Math.max(0, Math.min(max, lngToX(b[2], z)));
    const y0 = Math.max(0, Math.min(max, latToY(b[3], z)));
    const y1 = Math.max(0, Math.min(max, latToY(b[1], z)));
    n += (x1 - x0 + 1) * (y1 - y0 + 1);
  }
  return n;
}

/** Bounds of the points, grown by `marginKm` on every side. */
export function boundsAround(points: LatLng[], marginKm = ROUTE_MARGIN_KM): Bounds | null {
  if (points.length === 0) return null;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const p of points) {
    w = Math.min(w, p.longitude);
    e = Math.max(e, p.longitude);
    s = Math.min(s, p.latitude);
    n = Math.max(n, p.latitude);
  }
  const dLat = marginKm / 111.32;
  const midLat = ((s + n) / 2) * (Math.PI / 180);
  const dLng = marginKm / (111.32 * Math.max(0.1, Math.cos(midLat)));
  return [Math.max(-180, w - dLng), clampLat(s - dLat), Math.min(180, e + dLng), clampLat(n + dLat)];
}

export interface MapSection {
  /** 1-based, in route order. */
  index: number;
  bounds: Bounds;
  tiles: number;
}

/**
 * Splits a route into consecutive sections whose padded bounding box stays
 * within the per-download tile limit. Each section overlaps the next by one
 * point so there is no gap between them.
 */
export function splitRouteIntoSections(route: LatLng[], maxTiles = MAX_TILES_PER_DOWNLOAD, marginKm = ROUTE_MARGIN_KM, maxZoom = OFFLINE_MAX_ZOOM): MapSection[] {
  const sections: MapSection[] = [];
  route = densify(route);
  if (route.length === 0) return sections;
  let start = 0;
  while (start < route.length) {
    let end = start + 1;
    let best = boundsAround(route.slice(start, end), marginKm)!;
    // Grow the section point by point while it still fits.
    while (end < route.length) {
      const next = boundsAround(route.slice(start, end + 1), marginKm)!;
      if (tileCount(next, OFFLINE_MIN_ZOOM, maxZoom) > maxTiles) break;
      best = next;
      end++;
    }
    sections.push({ index: sections.length + 1, bounds: best, tiles: tileCount(best, OFFLINE_MIN_ZOOM, maxZoom) });
    if (end >= route.length) break;
    start = end - 1 > start ? end - 1 : end;
  }
  return sections;
}

/** Adds points along long straight stretches (at most ~3 km apart) so sections never leave a gap. */
export function densify(route: LatLng[], stepKm = 3): LatLng[] {
  if (route.length < 2) return route;
  const out: LatLng[] = [route[0]];
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    const dy = (b.latitude - a.latitude) * 111.32;
    const dx = (b.longitude - a.longitude) * 111.32 * Math.cos((((a.latitude + b.latitude) / 2) * Math.PI) / 180);
    const n = Math.ceil(Math.hypot(dx, dy) / stepKm);
    for (let k = 1; k < n; k++) out.push({ latitude: a.latitude + ((b.latitude - a.latitude) * k) / n, longitude: a.longitude + ((b.longitude - a.longitude) * k) / n });
    out.push(b);
  }
  return out;
}

/** Thins a long GPS track so splitting stays fast (keeps the first and last point). */
export function thinRoute(route: LatLng[], maxPoints = 600): LatLng[] {
  if (route.length <= maxPoints) return route;
  const step = (route.length - 1) / (maxPoints - 1);
  return Array.from({ length: maxPoints }, (_, i) => route[Math.round(i * step)]);
}
