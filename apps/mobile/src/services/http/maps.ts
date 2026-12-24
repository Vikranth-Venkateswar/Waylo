import type { ActivityType, LatLng } from '../../types/models';
import { http } from './index';

export interface TripRouteDto {
  /** Road route, or null when the server has none (no map key, daily cap reached, no road found). */
  path: LatLng[] | null;
  distanceM: number | null;
  durationSec: number | null;
}

export const mapsApi = {
  /** Road route between two places, used to save a solo trip's map for offline use. */
  route: (start: LatLng, destination: LatLng, type: ActivityType) => http.post<TripRouteDto>('/maps/route', { start, destination, type }, { timeoutMs: 12_000 }),
};
