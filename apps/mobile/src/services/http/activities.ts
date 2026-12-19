/**
 * Every activity-related API call lives in this file (docs/api/activities.md),
 * so the wire format can be reconciled with the backend in one place.
 */
import type { ActivitiesRemote, StopPayload } from '../../tracking/sync';
import type { RawSample, TripDestination } from '../../tracking/types';
import type { Activity, ActivitySegment, ActivityStats, ActivityStop, ActivityType, LatLng, PersonalRecord, StopCategory, Visibility } from '../../types/models';
import { mapMedia, mapUserSummary, type MediaDto, type UserSummaryDto } from './dto';
import { http } from './index';

/* ───────── Wire shapes ───────── */

export interface ActivityStatsDto extends ActivityStats {
  /** False when the device recorded no reliable altitude. */
  hasElevation?: boolean;
}

export interface ActivityStopDto extends Omit<ActivityStop, 'category'> {
  category: string;
  status?: 'suggested' | 'confirmed' | 'ignored';
}

export interface ActivityDto {
  id: string;
  clientId?: string;
  user: UserSummaryDto;
  type: string;
  status?: string;
  title: string;
  description?: string;
  startedAt: string | null;
  endedAt: string | null;
  startName?: string;
  endName?: string;
  visibility: string;
  route?: LatLng[];
  elevation?: number[];
  speed?: number[];
  stats: ActivityStatsDto;
  stops?: ActivityStopDto[];
  segments?: ActivitySegment[];
  media?: MediaDto[];
  groupId?: string;
  likeCount?: number;
  commentCount?: number;
  simulated?: boolean;
  lastClientSeq?: number | null;
  detailed?: boolean;
}

export interface Page<T> {
  items: T[];
  nextCursor?: string | null;
}

export interface PointsResult {
  received: number;
  inserted: number;
  duplicates: number;
  lastSeq: number | null;
}

export interface AnalyticsSummaryDto {
  period: string;
  totals?: Record<string, number>;
  buckets?: Record<string, unknown>[];
  [key: string]: unknown;
}

/* ───────── Mapping ───────── */

const STOP_CATEGORIES: StopCategory[] = ['food', 'fuel', 'rest', 'photo', 'mechanical', 'traffic', 'other'];
const asCategory = (c: string): StopCategory => (STOP_CATEGORIES.includes(c as StopCategory) ? (c as StopCategory) : 'other');

export function mapActivity(dto: ActivityDto): Activity {
  const started = dto.startedAt ?? new Date(0).toISOString();
  return {
    id: dto.id,
    user: mapUserSummary(dto.user),
    type: dto.type as ActivityType,
    title: dto.title,
    description: dto.description,
    startedAt: started,
    endedAt: dto.endedAt ?? started,
    startName: dto.startName || 'Start',
    endName: dto.endName || 'Finish',
    visibility: dto.visibility as Visibility,
    route: dto.route ?? [],
    // Empty when the device had no reliable altitude / in list responses. Never padded with zeros.
    elevation: dto.elevation ?? [],
    speed: dto.speed ?? [],
    stats: dto.stats,
    // Ignored suggestions are not part of the journey.
    stops: (dto.stops ?? []).filter((s) => s.status !== 'ignored').map((s) => ({ ...s, category: asCategory(s.category) })),
    segments: dto.segments ?? [],
    media: (dto.media ?? []).map(mapMedia),
    groupId: dto.groupId,
    likeCount: dto.likeCount ?? 0,
    commentCount: dto.commentCount ?? 0,
    simulated: dto.simulated ?? false,
  };
}

/** One raw sample as the server expects it. Nothing is rounded, smoothed or filled in. */
const toPoint = (s: RawSample) => ({
  seq: s.seq,
  t: Math.round(s.t),
  lat: s.lat,
  lng: s.lng,
  alt: s.alt,
  speed: s.speed,
  heading: s.heading,
  acc: s.acc,
  altAcc: s.altAcc,
  paused: s.paused || undefined,
});

const toStopBody = (s: Partial<StopPayload>) => ({
  name: s.name,
  category: s.category,
  note: s.note,
  latitude: s.latitude,
  longitude: s.longitude,
  arrivedAt: s.arrivedAt,
  departedAt: s.departedAt,
});

/* ───────── Calls ───────── */

export const activitiesApi = {
  create: (input: { clientId: string; type: string; title?: string; visibility?: string; groupId?: string; destination?: TripDestination }) =>
    http.post<ActivityDto>('/activities', { ...input, source: 'device' }),
  transition: (id: string, kind: 'start' | 'pause' | 'resume' | 'discard', at: number) => http.post<ActivityDto>(`/activities/${id}/${kind}`, { at }),
  finish: (id: string, input: { at: number; title?: string; visibility?: string }) => http.post<ActivityDto>(`/activities/${id}/finish`, input, { timeoutMs: 60_000 }),
  uploadPoints: (id: string, samples: RawSample[]) => http.post<PointsResult>(`/activities/${id}/points`, { points: samples.map(toPoint) }, { timeoutMs: 45_000 }),
  /** The caller's recording in progress on the server, if any. */
  active: async () => (await http.get<{ activity: ActivityDto | null }>('/activities/active')).activity,
  get: (id: string) => http.get<ActivityDto>(`/activities/${id}`),
  byUser: (userId: string, query?: { limit?: number; cursor?: string; type?: string }) =>
    http.get<Page<ActivityDto>>(`/users/${userId}/activities`, { query: { limit: 50, ...query } }),
  feed: (query?: { limit?: number; cursor?: string; scope?: 'all' | 'following' }) => http.get<Page<ActivityDto>>('/activities/feed', { query: { limit: 30, ...query } }),
  update: (id: string, patch: { title?: string; description?: string | null; visibility?: string; destination?: TripDestination | null }) => http.patch<ActivityDto>(`/activities/${id}`, patch),
  remove: (id: string) => http.delete<void>(`/activities/${id}`),
  addStop: (id: string, stop: StopPayload) => http.post<{ id: string }>(`/activities/${id}/stops`, toStopBody(stop)),
  updateStop: (id: string, stopId: string, stop: Partial<StopPayload>) => {
    // Position is fixed once a stop exists; only its description and times change.
    const { latitude: _lat, longitude: _lng, ...rest } = toStopBody(stop);
    return http.patch<void>(`/activities/${id}/stops/${stopId}`, rest);
  },
  removeStop: (id: string, stopId: string) => http.delete<void>(`/activities/${id}/stops/${stopId}`),
  records: (userId: string) => http.get<PersonalRecord[] | Page<PersonalRecord>>(`/users/${userId}/records`),
  analyticsSummary: (query: { period: 'day' | 'week' | 'month' | 'year'; type?: string; tzOffsetMin?: number }) =>
    http.get<AnalyticsSummaryDto>('/analytics/summary', { query }),
};

/** Adapter used by the tracking sync queue. */
export const activitiesRemote: ActivitiesRemote = {
  create: async (input) => {
    const a = await activitiesApi.create(input);
    return { id: a.id, lastClientSeq: a.lastClientSeq };
  },
  transition: async (id, kind, at) => {
    await activitiesApi.transition(id, kind, at);
  },
  finish: async (id, input) => {
    await activitiesApi.finish(id, input);
  },
  discard: async (id, at) => {
    await activitiesApi.transition(id, 'discard', at);
  },
  uploadPoints: async (id, samples) => {
    const res = await activitiesApi.uploadPoints(id, samples);
    return { lastSeq: res?.lastSeq };
  },
  setDestination: async (id, destination) => {
    await activitiesApi.update(id, { destination });
  },
  addStop: (id, stop) => activitiesApi.addStop(id, stop),
  updateStop: async (id, stopId, stop) => {
    await activitiesApi.updateStop(id, stopId, stop);
  },
  removeStop: async (id, stopId) => {
    await activitiesApi.removeStop(id, stopId);
  },
};

export async function fetchAllPages<T>(load: (cursor?: string) => Promise<Page<T>>, maxPages = 4): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const page = await load(cursor);
    out.push(...(page.items ?? []));
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return out;
}
