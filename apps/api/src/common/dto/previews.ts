import { decodePolyline, type LatLng, simplifyPath } from '../geo/geo.js';
import { enumToApi } from '../http/schemas.js';
import type { Prisma } from '../../generated/prisma/client.js';

/* ───────────── Activity preview (embedded in posts, stories, messages) ───────────── */

export const activityPreviewSelect = {
  id: true,
  userId: true,
  type: true,
  title: true,
  startName: true,
  endName: true,
  distanceM: true,
  elapsedSec: true,
  movingSec: true,
  avgSpeedKmh: true,
  elevationGainM: true,
  stopCount: true,
  endedAt: true,
  routePolyline: true,
  publicRoutePolyline: true,
  source: true,
  status: true,
  visibility: true,
  deletedAt: true,
} satisfies Prisma.ActivitySelect;
export type ActivityPreviewRow = Prisma.ActivityGetPayload<{ select: typeof activityPreviewSelect }>;

/** Matches the mobile app's `ActivityPreview` model. */
export interface ActivityPreviewDto {
  id: string;
  type: string;
  title: string;
  startName: string;
  endName: string;
  distanceKm: number;
  elapsedSec: number;
  movingSec: number;
  avgSpeedKmh: number;
  elevationGainM: number;
  stopCount: number;
  routePreview: LatLng[];
  simulated: boolean;
  /** When the journey finished (ISO), if it has. */
  finishedAt?: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** At most ~60 points: enough for a thumbnail, cheap to send in a feed. */
export function previewPath(polyline: string | null | undefined): LatLng[] {
  if (!polyline) return [];
  let path = decodePolyline(polyline);
  for (let tol = 20; path.length > 60 && tol < 5000; tol *= 2) path = simplifyPath(path, tol);
  return path;
}

/**
 * `viewerId` decides which route is used: the owner gets the full route,
 * everyone else only ever gets the privacy-trimmed one.
 */
export function toActivityPreview(a: ActivityPreviewRow, viewerId: string | null): ActivityPreviewDto {
  const polyline = viewerId === a.userId ? a.routePolyline : a.publicRoutePolyline;
  return {
    id: a.id,
    type: enumToApi(a.type),
    title: a.title,
    startName: a.startName,
    endName: a.endName,
    distanceKm: round1(a.distanceM / 1000),
    elapsedSec: a.elapsedSec,
    movingSec: a.movingSec,
    avgSpeedKmh: round1(a.avgSpeedKmh),
    elevationGainM: Math.round(a.elevationGainM ?? 0),
    stopCount: a.stopCount,
    routePreview: previewPath(polyline),
    simulated: a.source === 'SIMULATED',
    finishedAt: a.endedAt?.toISOString(),
  };
}

/* ───────────── Group preview ───────────── */

export const groupPreviewSelect = {
  id: true,
  name: true,
  activityType: true,
  status: true,
  visibility: true,
  startName: true,
  destinationName: true,
  scheduledAt: true,
  distanceM: true,
  routePolyline: true,
  removedAt: true,
  _count: { select: { members: { where: { status: 'JOINED' } } } },
} satisfies Prisma.GroupSelect;
export type GroupPreviewRow = Prisma.GroupGetPayload<{ select: typeof groupPreviewSelect }>;

/** Matches the mobile app's `GroupPreview` model. */
export interface GroupPreviewDto {
  id: string;
  name: string;
  activityType: string;
  status: string;
  startName: string;
  destinationName: string;
  scheduledAt: string;
  participantCount: number;
  distanceKm: number;
  routePreview: LatLng[];
}

export function toGroupPreview(g: GroupPreviewRow): GroupPreviewDto {
  return {
    id: g.id,
    name: g.name,
    activityType: enumToApi(g.activityType),
    status: enumToApi(g.status),
    startName: g.startName,
    destinationName: g.destinationName,
    scheduledAt: g.scheduledAt.toISOString(),
    participantCount: g._count.members,
    distanceKm: round1(g.distanceM / 1000),
    routePreview: previewPath(g.routePolyline),
  };
}
