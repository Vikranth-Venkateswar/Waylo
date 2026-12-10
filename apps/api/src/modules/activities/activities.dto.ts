import { type MediaDto, mediaSelect, toMediaDto, toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { previewPath } from '../../common/dto/previews.js';
import { decodePolyline, type LatLng } from '../../common/geo/geo.js';
import { enumToApi } from '../../common/http/schemas.js';
import type { ActivitySegment, ActivitySplit, ActivityStop, ActivityTrack, PersonalRecord, Prisma } from '../../generated/prisma/client.js';
import { applyMask, isPlaceHidden, type PrivacyOptions, visibilityMask } from './engine/index.js';

export const activitySelect = {
  id: true,
  userId: true,
  clientId: true,
  type: true,
  status: true,
  source: true,
  title: true,
  description: true,
  visibility: true,
  groupId: true,
  startedAt: true,
  endedAt: true,
  startName: true,
  endName: true,
  destinationName: true,
  destinationLat: true,
  destinationLng: true,
  distanceM: true,
  elapsedSec: true,
  movingSec: true,
  stoppedSec: true,
  avgSpeedKmh: true,
  movingAvgSpeedKmh: true,
  maxSpeedKmh: true,
  elevationGainM: true,
  elevationLossM: true,
  stopCount: true,
  avgCadenceRpm: true,
  avgPowerW: true,
  avgHeartRateBpm: true,
  pointCount: true,
  lastClientSeq: true,
  routePolyline: true,
  publicRoutePolyline: true,
  roadSnapped: true,
  processedAt: true,
  likeCount: true,
  commentCount: true,
  createdAt: true,
  deletedAt: true,
  user: { select: { ...userSummarySelect, isPrivate: true, status: true } },
} satisfies Prisma.ActivitySelect;
export type ActivityRow = Prisma.ActivityGetPayload<{ select: typeof activitySelect }>;

export const activityMediaSelect = { position: true, lat: true, lng: true, media: { select: mediaSelect } } satisfies Prisma.ActivityMediaSelect;
export type ActivityMediaRow = Prisma.ActivityMediaGetPayload<{ select: typeof activityMediaSelect }>;

export interface ActivityStatsDto {
  distanceKm: number;
  /** Active time (moving + stopped); paused time is excluded. */
  elapsedSec: number;
  movingSec: number;
  stoppedSec: number;
  avgSpeedKmh: number;
  movingAvgSpeedKmh: number;
  /** Highest sustained speed after rejecting GPS spikes. */
  maxSpeedKmh: number;
  /** 0 when `hasElevation` is false. */
  elevationGainM: number;
  elevationLossM: number;
  /** False when the device recorded no reliable altitude: the app must show "—", not 0 m. */
  hasElevation: boolean;
  stopCount: number;
  /** Present only when real sensor samples were recorded. */
  avgCadenceRpm?: number;
  avgPowerW?: number;
  avgHeartRateBpm?: number;
}

export interface ActivityStopDto {
  id: string;
  name: string;
  category: string;
  coord: LatLng;
  arrivedAt: string;
  departedAt: string;
  durationSec: number;
  distanceFromStartKm: number;
  /** Index into `route`. */
  routeIndex: number;
  source: 'auto' | 'manual';
  /** `suggested` stops were detected automatically and await confirm / ignore. */
  status: 'suggested' | 'confirmed' | 'ignored';
  note?: string;
}

export interface ActivitySegmentDto {
  id: string;
  index: number;
  fromName: string;
  toName: string;
  distanceKm: number;
  durationSec: number;
  movingSec: number;
  avgSpeedKmh: number;
  startAt: string;
  endAt: string;
  startRouteIndex: number;
  endRouteIndex: number;
}

export interface ActivitySplitDto {
  index: number;
  distanceKm: number;
  durationSec: number;
  movingSec: number;
  paceSecPerKm: number;
  elevationGainM?: number;
}

/** Mirrors the mobile `Activity` model (plus fields the real backend adds). */
export interface ActivityDto {
  id: string;
  clientId?: string;
  user: UserSummaryDto;
  type: string;
  status: string;
  title: string;
  description?: string;
  startedAt: string | null;
  endedAt: string | null;
  startName: string;
  endName: string;
  visibility: string;
  destination?: { name: string; latitude: number; longitude: number };
  /** Replay route. Other people receive it privacy-trimmed. Preview-sized in list responses. */
  route: LatLng[];
  /** Metres, one per route point. Empty when no reliable altitude exists (and in list responses). */
  elevation: number[];
  /** km/h, one per route point (0 while stopped). Empty in list responses. */
  speed: number[];
  /** Seconds since the start, one per route point. Empty in list responses. */
  timeOffsetsSec: number[];
  /** Metres from the start, one per route point. Empty in list responses. */
  distancesM: number[];
  stats: ActivityStatsDto;
  stops: ActivityStopDto[];
  segments: ActivitySegmentDto[];
  splits: ActivitySplitDto[];
  media: MediaDto[];
  groupId?: string;
  likeCount: number;
  commentCount: number;
  liked: boolean;
  /** True for demo / test recordings (source SIMULATED). */
  simulated: boolean;
  roadSnapped: boolean;
  isOwner: boolean;
  /** Raw samples received so far and the highest sequence number (owner only; for upload recovery). */
  pointCount?: number;
  lastClientSeq?: number;
  /** False for list responses: fetch GET /activities/:id for the full track. */
  detailed: boolean;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function toStatsDto(a: ActivityRow): ActivityStatsDto {
  return {
    distanceKm: r2(a.distanceM / 1000),
    elapsedSec: a.elapsedSec,
    movingSec: a.movingSec,
    stoppedSec: a.stoppedSec,
    avgSpeedKmh: r1(a.avgSpeedKmh),
    movingAvgSpeedKmh: r1(a.movingAvgSpeedKmh),
    maxSpeedKmh: r1(a.maxSpeedKmh),
    elevationGainM: Math.round(a.elevationGainM ?? 0),
    elevationLossM: Math.round(a.elevationLossM ?? 0),
    hasElevation: a.elevationGainM !== null,
    stopCount: a.stopCount,
    avgCadenceRpm: a.avgCadenceRpm === null ? undefined : Math.round(a.avgCadenceRpm),
    avgPowerW: a.avgPowerW === null ? undefined : Math.round(a.avgPowerW),
    avgHeartRateBpm: a.avgHeartRateBpm === null ? undefined : Math.round(a.avgHeartRateBpm),
  };
}

function base(a: ActivityRow, viewerId: string | null, liked: boolean): Omit<ActivityDto, 'route' | 'elevation' | 'speed' | 'timeOffsetsSec' | 'distancesM' | 'stops' | 'segments' | 'splits' | 'media' | 'detailed'> {
  const isOwner = viewerId === a.userId;
  return {
    id: a.id,
    clientId: isOwner ? (a.clientId ?? undefined) : undefined,
    user: toUserSummary(a.user),
    type: enumToApi(a.type),
    status: enumToApi(a.status),
    title: a.title,
    description: a.description ?? undefined,
    startedAt: a.startedAt?.toISOString() ?? null,
    endedAt: a.endedAt?.toISOString() ?? null,
    startName: a.startName,
    endName: a.endName,
    visibility: enumToApi(a.visibility),
    // A planned destination is the owner's business only.
    destination:
      isOwner && a.destinationName && a.destinationLat !== null && a.destinationLng !== null
        ? { name: a.destinationName, latitude: a.destinationLat, longitude: a.destinationLng }
        : undefined,
    stats: toStatsDto(a),
    groupId: a.groupId ?? undefined,
    likeCount: a.likeCount,
    commentCount: a.commentCount,
    liked,
    simulated: a.source === 'SIMULATED',
    roadSnapped: a.roadSnapped,
    isOwner,
    pointCount: isOwner ? a.pointCount : undefined,
    lastClientSeq: isOwner ? a.lastClientSeq : undefined,
  };
}

/** List item: same shape as the detail, with a preview-sized route and no series. */
export function toActivityListDto(a: ActivityRow, viewerId: string | null, liked: boolean): ActivityDto {
  return {
    ...base(a, viewerId, liked),
    route: previewPath(viewerId === a.userId ? a.routePolyline : a.publicRoutePolyline),
    elevation: [],
    speed: [],
    timeOffsetsSec: [],
    distancesM: [],
    stops: [],
    segments: [],
    splits: [],
    media: [],
    detailed: false,
  };
}

/** Index of the last entry at or before `value` in an ascending array. */
function indexAtOrBefore(values: number[], value: number): number {
  let lo = 0;
  let hi = values.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid]! <= value) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

export interface ActivityDetailParts {
  track: ActivityTrack | null;
  stops: ActivityStop[];
  segments: ActivitySegment[];
  splits: ActivitySplit[];
  media: ActivityMediaRow[];
  liked: boolean;
  /** The owner's privacy settings. Applied whenever the viewer is not the owner. */
  privacy: PrivacyOptions;
}

export function toActivityDetailDto(a: ActivityRow, viewerId: string | null, parts: ActivityDetailParts): ActivityDto {
  const isOwner = viewerId === a.userId;
  const fullPath = parts.track ? decodePolyline(parts.track.polyline) : [];
  const t = parts.track;
  // Guard against a track whose arrays disagree (never expected; avoids leaking misaligned data).
  const aligned = t !== null && t.timeOffsetsSec.length === fullPath.length && t.distancesM.length === fullPath.length && t.speedsKmh.length === fullPath.length;
  let route = aligned ? fullPath : [];
  let times = aligned ? t!.timeOffsetsSec : [];
  let dists = aligned ? t!.distancesM : [];
  let speeds = aligned ? t!.speedsKmh : [];
  let elev = aligned && t!.elevationsM.length === fullPath.length ? t!.elevationsM : [];
  const total = dists[dists.length - 1] ?? a.distanceM;

  if (!isOwner && route.length) {
    const mask = visibilityMask(route, dists, parts.privacy);
    route = applyMask(route, mask);
    times = applyMask(times, mask);
    dists = applyMask(dists, mask);
    speeds = applyMask(speeds, mask);
    elev = elev.length ? applyMask(elev, mask) : [];
  }

  const startMs = a.startedAt?.getTime() ?? 0;
  const indexAt = (when: Date) => (times.length ? indexAtOrBefore(times, Math.round((when.getTime() - startMs) / 1000)) : 0);

  const stops = parts.stops
    .filter((s) => s.status !== 'IGNORED' || isOwner)
    .filter((s) => isOwner || !isPlaceHidden({ latitude: s.lat, longitude: s.lng, distanceFromStartM: s.distanceFromStartM }, total, parts.privacy))
    .sort((x, y) => x.arrivedAt.getTime() - y.arrivedAt.getTime())
    .map(
      (s): ActivityStopDto => ({
        id: s.id,
        name: s.name,
        category: enumToApi(s.category),
        coord: { latitude: s.lat, longitude: s.lng },
        arrivedAt: s.arrivedAt.toISOString(),
        departedAt: (s.departedAt ?? new Date(s.arrivedAt.getTime() + s.durationSec * 1000)).toISOString(),
        durationSec: s.durationSec,
        distanceFromStartKm: r2(s.distanceFromStartM / 1000),
        routeIndex: indexAt(s.arrivedAt),
        source: s.source === 'MANUAL' ? 'manual' : 'auto',
        status: enumToApi(s.status) as ActivityStopDto['status'],
        // Notes are private to the owner.
        note: isOwner ? (s.note ?? undefined) : undefined,
      }),
    );

  return {
    ...base(a, viewerId, parts.liked),
    route,
    elevation: elev,
    speed: speeds,
    timeOffsetsSec: times,
    distancesM: dists,
    stops,
    segments: parts.segments
      .sort((x, y) => x.index - y.index)
      .map((s) => ({
        id: s.id,
        index: s.index,
        fromName: s.fromName,
        toName: s.toName,
        distanceKm: r2(s.distanceM / 1000),
        durationSec: s.durationSec,
        movingSec: s.movingSec,
        avgSpeedKmh: r1(s.avgSpeedKmh),
        startAt: s.startAt.toISOString(),
        endAt: s.endAt.toISOString(),
        startRouteIndex: indexAt(s.startAt),
        endRouteIndex: indexAt(s.endAt),
      })),
    splits: parts.splits
      .sort((x, y) => x.index - y.index)
      .map((s) => ({
        index: s.index,
        distanceKm: r2(s.distanceM / 1000),
        durationSec: s.durationSec,
        movingSec: s.movingSec,
        paceSecPerKm: Math.round(s.paceSecPerKm),
        elevationGainM: s.elevationGainM === null ? undefined : Math.round(s.elevationGainM),
      })),
    media: parts.media
      .filter((m) => m.media.status !== 'DELETED')
      .filter((m) => isOwner || m.lat === null || m.lng === null || !isPlaceHidden({ latitude: m.lat, longitude: m.lng, distanceFromStartM: total / 2 }, total, { hideEndsM: 0, zones: parts.privacy.zones }))
      .sort((x, y) => x.position - y.position)
      .map((m) => toMediaDto(m.media)),
    detailed: true,
  };
}

/** Mirrors the mobile `PersonalRecord` model. */
export interface PersonalRecordDto {
  id: string;
  type: string;
  key: string;
  label: string;
  value: string;
  unit: string;
  activityId: string;
  achievedAt: string;
}

function formatDuration(sec: number): string {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}:${String(ss).padStart(2, '0')}`;
}

export function toRecordDto(r: PersonalRecord): PersonalRecordDto {
  let value: string;
  let unit = r.unit;
  if (r.unit === 's') {
    value = formatDuration(r.value);
    unit = '';
  } else if (r.unit === 'km') value = r.value >= 100 ? String(Math.round(r.value)) : (Math.round(r.value * 10) / 10).toFixed(1);
  else value = String(Math.round(r.value));
  return { id: r.id, type: enumToApi(r.type), key: r.key, label: r.label, value, unit, activityId: r.activityId, achievedAt: r.achievedAt.toISOString() };
}
