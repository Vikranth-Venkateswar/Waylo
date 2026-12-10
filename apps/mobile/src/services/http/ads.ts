import { http } from './index';
import type { AdDto, Page, SponsoredEventDto } from './socialDto';

/**
 * Ads and sponsored events (docs/api/media-ads-admin.md).
 *
 * The server only has two placements, the home feed and stories. Ads are never
 * requested from the tracking, map, live-ride or emergency screens.
 */
const enc = encodeURIComponent;

export const adsApi = {
  next: (placement: 'homeFeed' | 'story', count = 1) => http.get<{ items: AdDto[] }>('/ads/next', { query: { placement, count } }),
  /** Call once the ad is actually on screen. The server ignores repeats. */
  impression: (id: string) => http.post<unknown>(`/ads/${enc(id)}/impression`),
  /** Call before opening the advertiser's link. */
  click: (id: string) => http.post<unknown>(`/ads/${enc(id)}/click`),
};

/** No screen shows sponsored events yet; ready for when one is designed. */
export const sponsoredEventsApi = {
  list: (q: { cursor?: string; limit?: number } = {}) => http.get<Page<SponsoredEventDto>>('/sponsored-events', { query: q }),
  get: (id: string) => http.get<SponsoredEventDto>(`/sponsored-events/${enc(id)}`),
  leaderboard: (id: string) => http.get<unknown>(`/sponsored-events/${enc(id)}/leaderboard`),
  join: (id: string) => http.post<SponsoredEventDto>(`/sponsored-events/${enc(id)}/join`),
  leave: (id: string) => http.delete<SponsoredEventDto>(`/sponsored-events/${enc(id)}/join`),
};
