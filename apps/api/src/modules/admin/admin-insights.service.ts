import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { REDIS } from '../../common/redis/redis.module.js';
import { env } from '../../config/env.js';
import { MapsService } from '../maps/maps.service.js';
import { MediaQueue } from '../media/media.queue.js';
import { StorageService } from '../media/storage.service.js';

interface DayCount {
  day: Date;
  n: number;
}

/** Product analytics (counts only, never locations) and operational health for the dashboard. */
@Injectable()
export class AdminInsightsService {
  private readonly startedAt = Date.now();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly maps: MapsService,
    private readonly storage: StorageService,
    private readonly mediaQueue: MediaQueue,
  ) {}

  async overview(days: number) {
    const now = new Date();
    const since = new Date(now.getTime() - days * 86_400_000);
    const dayAgo = new Date(now.getTime() - 86_400_000);
    const p = this.prisma;
    const done = { status: 'COMPLETED', deletedAt: null } as const;
    const [users, newUsers, active24h, activeWindow, suspended, posts, newPosts, activities, newActivities, distance, groups, liveGroups, openReports, activeCampaigns, adTotals, signups, activityDays, byType] = await Promise.all([
      p.user.count({ where: { status: { not: 'DELETED' } } }),
      p.user.count({ where: { createdAt: { gte: since } } }),
      p.user.count({ where: { lastSeenAt: { gte: dayAgo } } }),
      p.user.count({ where: { lastSeenAt: { gte: since } } }),
      p.user.count({ where: { status: 'SUSPENDED' } }),
      p.post.count({ where: { deletedAt: null, removedAt: null } }),
      p.post.count({ where: { deletedAt: null, removedAt: null, createdAt: { gte: since } } }),
      p.activity.count({ where: done }),
      p.activity.count({ where: { ...done, endedAt: { gte: since } } }),
      p.activity.aggregate({ where: { ...done, endedAt: { gte: since } }, _sum: { distanceM: true } }),
      p.group.count({ where: { removedAt: null } }),
      p.group.count({ where: { removedAt: null, status: 'LIVE' } }),
      p.report.count({ where: { status: { in: ['OPEN', 'REVIEWING'] } } }),
      p.campaign.count({ where: { status: 'ACTIVE', startsAt: { lte: now }, endsAt: { gt: now } } }),
      p.adStatDaily.aggregate({ where: { day: { gte: since } }, _sum: { impressions: true, clicks: true } }),
      p.$queryRaw<DayCount[]>`SELECT ("createdAt" AT TIME ZONE 'UTC')::date AS day, count(*)::int AS n FROM "users" WHERE "createdAt" >= ${since} GROUP BY 1 ORDER BY 1`,
      p.$queryRaw<DayCount[]>`SELECT ("endedAt" AT TIME ZONE 'UTC')::date AS day, count(*)::int AS n FROM "activities" WHERE "status" = 'COMPLETED' AND "deletedAt" IS NULL AND "endedAt" >= ${since} GROUP BY 1 ORDER BY 1`,
      p.activity.groupBy({ by: ['type'], where: { ...done, endedAt: { gte: since } }, _count: true }),
    ]);
    const impressions = adTotals._sum.impressions ?? 0;
    const clicks = adTotals._sum.clicks ?? 0;
    return {
      days,
      users: { total: users, new: newUsers, active24h, activeInWindow: activeWindow, suspended },
      posts: { total: posts, new: newPosts },
      activities: { total: activities, completedInWindow: newActivities, distanceKmInWindow: Math.round((distance._sum.distanceM ?? 0) / 100) / 10 },
      groups: { total: groups, live: liveGroups },
      moderation: { openReports },
      ads: { activeCampaigns, impressions, clicks, ctr: impressions ? Math.round((clicks / impressions) * 10000) / 100 : 0 },
      series: { signups: fillDays(signups, since), activities: fillDays(activityDays, since) },
      activitiesByType: byType.map((t) => ({ type: t.type.toLowerCase(), count: t._count })).sort((a, b) => b.count - a.count),
    };
  }

  async health() {
    const timed = async (fn: () => Promise<unknown>): Promise<{ status: 'up' | 'down'; ms: number }> => {
      const t = Date.now();
      try {
        await fn();
        return { status: 'up', ms: Date.now() - t };
      } catch {
        return { status: 'down', ms: Date.now() - t };
      }
    };
    const [database, redis, storage, queue, maps, media] = await Promise.all([
      timed(() => this.prisma.$queryRaw`SELECT 1`),
      timed(() => this.redis.ping()),
      timed(async () => {
        if (!(await this.storage.ping())) throw new Error('unreachable');
      }),
      this.mediaQueue.counts().catch(() => null),
      this.maps.usage(),
      this.prisma.media.groupBy({ by: ['status'], _count: true }),
    ]);
    const mem = process.memoryUsage();
    return {
      status: database.status === 'up' && redis.status === 'up' ? (storage.status === 'up' ? 'ok' : 'degraded') : 'down',
      uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      environment: env.NODE_ENV,
      node: process.version,
      memoryMb: { rss: Math.round(mem.rss / 1048576), heapUsed: Math.round(mem.heapUsed / 1048576) },
      database,
      redis,
      storage,
      queues: { mediaProcessing: queue },
      media: Object.fromEntries(media.map((m) => [m.status.toLowerCase(), m._count])),
      maps: { ...maps, usedPct: maps.cap ? Math.round((maps.today / maps.cap) * 1000) / 10 : 0 },
      // Booleans only: the dashboard never receives a credential.
      integrations: {
        googleMaps: maps.enabled,
        email: env.MAIL_PROVIDER === 'smtp' && Boolean(env.SMTP_HOST),
        sms: env.SMS_PROVIDER === 'twilio',
        pushFcm: Boolean(env.FCM_SERVICE_ACCOUNT_BASE64),
        pushApns: Boolean(env.APNS_KEY_ID && env.APNS_KEY_BASE64),
        pushExpo: Boolean(env.EXPO_ACCESS_TOKEN),
      },
    };
  }
}

/** A continuous day series, so a quiet day shows as 0 instead of being skipped. */
function fillDays(rows: DayCount[], since: Date): { day: string; count: number }[] {
  const byDay = new Map(rows.map((r) => [r.day.toISOString().slice(0, 10), r.n]));
  const out: { day: string; count: number }[] = [];
  const d = new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate()));
  const end = Date.now();
  for (; d.getTime() <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    out.push({ day: key, count: byDay.get(key) ?? 0 });
  }
  return out;
}
