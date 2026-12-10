import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { decodePolyline, encodePolyline, type LatLng } from '../../common/geo/geo.js';
import { REDIS } from '../../common/redis/redis.module.js';
import { env } from '../../config/env.js';

export type TravelMode = 'DRIVE' | 'TWO_WHEELER' | 'BICYCLE' | 'WALK';

export interface PlannedRoute {
  polyline: string;
  path: LatLng[];
  distanceM: number;
  durationSec: number;
}

export interface PlaceName {
  /** Short label for lists: locality or neighbourhood ("Mahabalipuram"). */
  name: string;
  /** Full formatted address. */
  address: string;
}

/**
 * Server-side Google Maps Platform access. Uses ONE server key
 * (GOOGLE_MAPS_SERVER_KEY) restricted to exactly these APIs:
 *
 *   Geocoding API   reverse geocoding of start / end / stop names, address search
 *   Routes API      planned routes for group rides and destinations
 *   Roads API       optional road snapping of a finished drive / ride
 *   Elevation API   terrain elevation when the device recorded no altitude
 *
 * Cost controls: every answer is cached in Redis, a daily request ceiling is
 * enforced across all instances, and nothing here is ever called per GPS
 * sample. Without a key (or once the ceiling is hit) every method returns
 * null and callers fall back: coordinates instead of names, a straight line
 * instead of a road route, device altitude only.
 *
 * Requests are logged by API name and status only: never the key, never coordinates.
 */
@Injectable()
export class MapsService {
  private readonly logger = new Logger(MapsService.name);
  /** Replaceable in tests. */
  fetchImpl: typeof fetch = (...args) => fetch(...args);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  get enabled(): boolean {
    return !!env.GOOGLE_MAPS_SERVER_KEY;
  }

  /** Name of a place from coordinates. Cached for 30 days on a ~110 m grid. */
  async reverseGeocode(point: LatLng): Promise<PlaceName | null> {
    const key = `maps:rg:${point.latitude.toFixed(3)},${point.longitude.toFixed(3)}`;
    return this.cached(key, 30 * 86_400, async () => {
      const data = await this.get<GeocodeResponse>('geocoding', 'https://maps.googleapis.com/maps/api/geocode/json', {
        latlng: `${point.latitude},${point.longitude}`,
        result_type: 'sublocality|locality|administrative_area_level_3|route',
      });
      const result = data?.results?.[0];
      if (!result) return null;
      return { name: shortName(result), address: result.formatted_address ?? '' };
    });
  }

  /** Coordinates of an address or place name. Cached for 30 days. */
  async geocode(query: string): Promise<(PlaceName & LatLng) | null> {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return this.cached(`maps:gc:${q}`, 30 * 86_400, async () => {
      const data = await this.get<GeocodeResponse>('geocoding', 'https://maps.googleapis.com/maps/api/geocode/json', { address: query.trim() });
      const result = data?.results?.[0];
      const loc = result?.geometry?.location;
      if (!result || !loc) return null;
      return { name: shortName(result), address: result.formatted_address ?? '', latitude: loc.lat, longitude: loc.lng };
    });
  }

  /** A road route between two points (Routes API). Cached for 7 days. */
  async route(origin: LatLng, destination: LatLng, mode: TravelMode = 'DRIVE', waypoints: LatLng[] = []): Promise<PlannedRoute | null> {
    const pts = [origin, ...waypoints, destination].map((p) => `${p.latitude.toFixed(5)},${p.longitude.toFixed(5)}`).join('|');
    return this.cached(`maps:rt:${mode}:${pts}`, 7 * 86_400, async () => {
      const wp = (p: LatLng) => ({ location: { latLng: { latitude: p.latitude, longitude: p.longitude } } });
      const data = await this.post<RoutesResponse>(
        'routes',
        'https://routes.googleapis.com/directions/v2:computeRoutes',
        { origin: wp(origin), destination: wp(destination), intermediates: waypoints.map(wp), travelMode: mode, polylineQuality: 'OVERVIEW' },
        { 'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline' },
      );
      const r = data?.routes?.[0];
      const polyline = r?.polyline?.encodedPolyline;
      if (!r || !polyline) return null;
      return { polyline, path: decodePolyline(polyline), distanceM: r.distanceMeters ?? 0, durationSec: Number.parseInt(r.duration ?? '0', 10) || 0 };
    });
  }

  /**
   * Snaps a recorded path to roads (Roads API, 100 points per request).
   * The caller passes an already simplified path; at most `maxRequests`
   * requests are made, and null is returned when the path would need more.
   */
  async snapToRoads(path: LatLng[], maxRequests = 10): Promise<LatLng[] | null> {
    if (!this.enabled || path.length < 2) return null;
    const chunks: LatLng[][] = [];
    for (let i = 0; i < path.length; i += 99) chunks.push(path.slice(Math.max(0, i - 1), i + 99)); // 1-point overlap keeps joins continuous
    if (chunks.length > maxRequests) return null;
    const out: LatLng[] = [];
    for (const chunk of chunks) {
      const data = await this.get<{ snappedPoints?: { location: { latitude: number; longitude: number } }[] }>('roads', 'https://roads.googleapis.com/v1/snapToRoads', {
        path: chunk.map((p) => `${p.latitude},${p.longitude}`).join('|'),
        interpolate: 'true',
      });
      if (!data?.snappedPoints?.length) return null;
      for (const s of data.snappedPoints) out.push({ latitude: s.location.latitude, longitude: s.location.longitude });
    }
    return out;
  }

  /** Terrain elevation in metres for each point (Elevation API, 512 points per request). */
  async elevations(path: LatLng[], maxRequests = 4): Promise<number[] | null> {
    if (!this.enabled || path.length === 0) return null;
    if (Math.ceil(path.length / 512) > maxRequests) return null;
    const out: number[] = [];
    for (let i = 0; i < path.length; i += 512) {
      const chunk = path.slice(i, i + 512);
      const data = await this.get<{ status?: string; results?: { elevation: number }[] }>('elevation', 'https://maps.googleapis.com/maps/api/elevation/json', {
        locations: `enc:${encodePolyline(chunk)}`,
      });
      if (!data?.results || data.results.length !== chunk.length) return null;
      for (const r of data.results) out.push(r.elevation);
    }
    return out;
  }

  /** Billable requests made today across all instances, and the ceiling. */
  async usage(): Promise<{ enabled: boolean; today: number; cap: number }> {
    const n = await this.redis.get(this.counterKey()).catch(() => null);
    return { enabled: this.enabled, today: Number(n ?? 0), cap: env.GOOGLE_MAPS_DAILY_REQUEST_CAP };
  }

  /* ───────────── internals ───────────── */

  private counterKey(): string {
    return `maps:count:${new Date().toISOString().slice(0, 10)}`;
  }

  private async cached<T>(key: string, ttlSec: number, load: () => Promise<T | null>): Promise<T | null> {
    if (!this.enabled) return null;
    try {
      const hit = await this.redis.get(key);
      if (hit) return JSON.parse(hit) as T;
    } catch {
      /* cache unavailable: fall through to the API */
    }
    const value = await load();
    if (value !== null) await this.redis.set(key, JSON.stringify(value), 'EX', ttlSec).catch(() => undefined);
    return value;
  }

  /** False once today's ceiling is reached. */
  private async admit(): Promise<boolean> {
    try {
      const key = this.counterKey();
      const n = await this.redis.incr(key);
      if (n === 1) await this.redis.expire(key, 2 * 86_400);
      if (n > env.GOOGLE_MAPS_DAILY_REQUEST_CAP) {
        if (n === env.GOOGLE_MAPS_DAILY_REQUEST_CAP + 1) this.logger.warn('Google Maps daily request cap reached; falling back until tomorrow (UTC)');
        return false;
      }
      return true;
    } catch {
      return true; // Redis down: do not block the feature, Google-side quotas still apply
    }
  }

  private async get<T>(api: string, url: string, params: Record<string, string>): Promise<T | null> {
    if (!this.enabled || !(await this.admit())) return null;
    const qs = new URLSearchParams({ ...params, key: env.GOOGLE_MAPS_SERVER_KEY! });
    return this.call<T>(api, `${url}?${qs.toString()}`, { method: 'GET' });
  }

  private async post<T>(api: string, url: string, body: unknown, headers: Record<string, string>): Promise<T | null> {
    if (!this.enabled || !(await this.admit())) return null;
    return this.call<T>(api, url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': env.GOOGLE_MAPS_SERVER_KEY!, ...headers },
      body: JSON.stringify(body),
    });
  }

  private async call<T>(api: string, url: string, init: RequestInit): Promise<T | null> {
    const started = Date.now();
    try {
      const res = await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(8000) });
      const json = (await res.json().catch(() => null)) as (T & { status?: string; error_message?: string; error?: { status?: string } }) | null;
      const status = json?.status ?? json?.error?.status ?? String(res.status);
      this.logger.log(`google ${api} status=${status} ${Date.now() - started}ms`);
      if (!res.ok || !json) return null;
      if (json.status && json.status !== 'OK' && json.status !== 'ZERO_RESULTS') return null;
      return json;
    } catch (e) {
      this.logger.warn(`google ${api} failed: ${e instanceof Error ? e.name : 'error'} ${Date.now() - started}ms`);
      return null;
    }
  }
}

interface GeocodeResult {
  formatted_address?: string;
  address_components?: { long_name: string; types: string[] }[];
  geometry?: { location?: { lat: number; lng: number } };
}
interface GeocodeResponse {
  status?: string;
  results?: GeocodeResult[];
}
interface RoutesResponse {
  routes?: { distanceMeters?: number; duration?: string; polyline?: { encodedPolyline?: string } }[];
}

function shortName(result: GeocodeResult): string {
  const pick = (type: string) => result.address_components?.find((c) => c.types.includes(type))?.long_name;
  return (
    pick('sublocality_level_1') ?? pick('sublocality') ?? pick('locality') ?? pick('administrative_area_level_3') ?? pick('route') ?? result.formatted_address?.split(',')[0] ?? ''
  );
}
