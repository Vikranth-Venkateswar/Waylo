import { Injectable, NotFoundException } from '@nestjs/common';
import { AccessService } from '../../common/access/access.service.js';
import { apiToEnum, enumToApi } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ActivityType } from '../../generated/prisma/client.js';
import { type PersonalRecordDto, toRecordDto } from './activities.dto.js';
import type { AnalyticsQuery } from './activities.schemas.js';

const DAY = 86_400_000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface AnalyticsBucketDto {
  label: string;
  /** Start (inclusive) and end (exclusive) of the bucket, UTC instants. */
  from: string;
  to: string;
  distanceKm: number;
  movingSec: number;
  stoppedSec: number;
  elevationGainM: number;
  activityCount: number;
  avgSpeedKmh: number;
}

/** Mirrors the mobile `AnalyticsSummary` model. */
export interface AnalyticsSummaryDto {
  period: 'day' | 'week' | 'month' | 'year';
  rangeLabel: string;
  buckets: AnalyticsBucketDto[];
  totals: { distanceKm: number; movingSec: number; stoppedSec: number; elevationGainM: number; activityCount: number; avgSpeedKmh: number; activeDays: number };
  /** Change vs the previous period of the same length, as a fraction (0.12 = +12%). 0 when there is nothing to compare with. */
  distanceDelta: number;
  byType: { type: string; distanceKm: number; count: number }[];
}

interface Range {
  /** Local-clock milliseconds (UTC ms + offset). */
  start: number;
  end: number;
  label: string;
}

interface Row {
  type: ActivityType;
  startedAt: Date | null;
  distanceM: number;
  movingSec: number;
  stoppedSec: number;
  elevationGainM: number | null;
}

/**
 * Bucket boundaries in the user's local clock. All arithmetic is done on
 * "local milliseconds" (UTC + offset) with the UTC getters, so the server's
 * own timezone never matters. Same buckets as the mobile prototype:
 * day = last 7 days, week = last 8 weeks, month = last 6 months, year = last 12 months.
 */
export function analyticsRanges(period: AnalyticsQuery['period'], localNow: number): { buckets: Range[]; rangeLabel: string } {
  const today = Math.floor(localNow / DAY) * DAY;
  if (period === 'day') {
    return {
      rangeLabel: 'Last 7 days',
      buckets: Array.from({ length: 7 }, (_, i) => {
        const start = today - (6 - i) * DAY;
        return { start, end: start + DAY, label: DAYS[new Date(start).getUTCDay()]! };
      }),
    };
  }
  if (period === 'week') {
    return {
      rangeLabel: 'Last 8 weeks',
      buckets: Array.from({ length: 8 }, (_, i) => {
        const end = today + DAY - (7 - i) * 7 * DAY;
        const start = end - 7 * DAY;
        const d = new Date(start);
        return { start, end, label: `${d.getUTCDate()}/${d.getUTCMonth() + 1}` };
      }),
    };
  }
  const count = period === 'month' ? 6 : 12;
  const base = new Date(localNow);
  return {
    rangeLabel: period === 'month' ? 'Last 6 months' : 'Last 12 months',
    buckets: Array.from({ length: count }, (_, i) => {
      const s = Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - (count - 1 - i), 1);
      const e = Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - (count - 1 - i) + 1, 1);
      return { start: s, end: e, label: MONTHS[new Date(s).getUTCMonth()]! };
    }),
  };
}

function aggregate(rows: Row[]) {
  let distanceM = 0;
  let movingSec = 0;
  let stoppedSec = 0;
  let gain = 0;
  for (const r of rows) {
    distanceM += r.distanceM;
    movingSec += r.movingSec;
    stoppedSec += r.stoppedSec;
    gain += r.elevationGainM ?? 0;
  }
  const distanceKm = distanceM / 1000;
  return {
    distanceKm: Math.round(distanceKm * 10) / 10,
    movingSec,
    stoppedSec,
    elevationGainM: Math.round(gain),
    activityCount: rows.length,
    avgSpeedKmh: movingSec > 0 ? Math.round((distanceKm / movingSec) * 36_000) / 10 : 0,
  };
}

@Injectable()
export class ActivityAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /** The caller's own totals. Simulated (demo) recordings are left out. */
  async summary(userId: string, query: AnalyticsQuery, nowMs: number = Date.now()): Promise<AnalyticsSummaryDto> {
    const off = query.tzOffsetMin * 60_000;
    const { buckets, rangeLabel } = analyticsRanges(query.period, nowMs + off);
    const full = { start: buckets[0]!.start, end: buckets[buckets.length - 1]!.end };
    const span = full.end - full.start;
    const rows: Row[] = await this.prisma.activity.findMany({
      where: {
        userId,
        status: 'COMPLETED',
        deletedAt: null,
        source: { not: 'SIMULATED' },
        ...(query.type !== 'all' ? { type: apiToEnum<ActivityType>(query.type) } : {}),
        startedAt: { gte: new Date(full.start - span - off), lt: new Date(full.end - off) },
      },
      select: { type: true, startedAt: true, distanceM: true, movingSec: true, stoppedSec: true, elevationGainM: true },
    });
    const local = (r: Row) => r.startedAt!.getTime() + off;
    const within = (r: Row, range: { start: number; end: number }) => local(r) >= range.start && local(r) < range.end;
    const current = rows.filter((r) => within(r, full));
    const previous = rows.filter((r) => within(r, { start: full.start - span, end: full.start }));
    const totals = aggregate(current);
    const prevKm = aggregate(previous).distanceKm;

    const types = new Map<ActivityType, { distanceM: number; count: number }>();
    for (const r of current) {
      const e = types.get(r.type) ?? { distanceM: 0, count: 0 };
      e.distanceM += r.distanceM;
      e.count += 1;
      types.set(r.type, e);
    }
    return {
      period: query.period,
      rangeLabel,
      buckets: buckets.map((b) => ({ label: b.label, from: new Date(b.start - off).toISOString(), to: new Date(b.end - off).toISOString(), ...aggregate(current.filter((r) => within(r, b))) })),
      totals: { ...totals, activeDays: new Set(current.map((r) => Math.floor(local(r) / DAY))).size },
      distanceDelta: prevKm > 0 ? Math.round(((totals.distanceKm - prevKm) / prevKm) * 1000) / 1000 : 0,
      byType: [...types.entries()].map(([type, v]) => ({ type: enumToApi(type), distanceKm: Math.round(v.distanceM / 100) / 10, count: v.count })).sort((a, b) => b.distanceKm - a.distanceKm),
    };
  }

  /** Personal records. Other people only see records set in activities they are allowed to see. */
  async records(viewerId: string, targetId: string): Promise<{ items: PersonalRecordDto[] }> {
    const isOwner = viewerId === targetId;
    if (!isOwner) {
      const target = await this.prisma.user.findUnique({ where: { id: targetId }, select: { id: true, isPrivate: true, status: true } });
      if (!target || !(await this.access.canView(viewerId, target, 'PUBLIC'))) throw new NotFoundException('User not found');
    }
    const follows = isOwner || (await this.access.follows(viewerId, targetId));
    const rows = await this.prisma.personalRecord.findMany({
      where: {
        userId: targetId,
        activity: { deletedAt: null, status: 'COMPLETED', ...(isOwner ? {} : { visibility: { in: follows ? ['PUBLIC', 'FOLLOWERS'] : ['PUBLIC'] } }) },
      },
      orderBy: [{ type: 'asc' }, { key: 'asc' }],
    });
    return { items: rows.map(toRecordDto) };
  }
}
