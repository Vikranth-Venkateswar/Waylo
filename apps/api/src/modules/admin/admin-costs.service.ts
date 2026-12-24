import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { env } from '../../config/env.js';
import { BunnyStreamService } from '../media/bunny-stream.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { computeCosts, type CostSummary, monthWindow } from './costs.js';

export interface StorageRow {
  host: 'r2' | 'bunny';
  type: 'image' | 'video';
  count: number;
  bytes: number;
}

export interface CostsDto extends CostSummary {
  storage: StorageRow[];
  bunny: {
    enabled: boolean;
    billingConnected: boolean;
    /** Straight from Bunny when the billing key is set; null otherwise or when Bunny did not answer. */
    thisMonthChargesUsd: number | null;
    balanceUsd: number | null;
    trafficBytesThisMonth: number | null;
    storageBytes: number | null;
    videoCount: number | null;
    viewsThisMonth: number | null;
    /** Why a Bunny figure is missing (key refused, timeout …). Never contains a key. */
    errors: string[];
  };
  alerts: { thresholds: readonly number[]; highestSentThisMonth: number | null };
}

/**
 * Media hosting costs for the admin dashboard, and budget alerts: every hour
 * the month-to-date spend is compared with COSTS_MONTHLY_BUDGET_USD and each
 * administrator is notified once per month at 50, 75, 90 and 100 %.
 */
@Injectable()
export class AdminCostsService {
  private readonly logger = new Logger(AdminCostsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bunny: BunnyStreamService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Stored files by host and type, from our own records (main files; renditions add roughly a third for photos). */
  private async storage(): Promise<StorageRow[]> {
    const rows = await this.prisma.$queryRaw<{ on_bunny: boolean; type: string; count: number; bytes: bigint }[]>`
      SELECT (variants->>'bunnyVideo') IS NOT NULL AS on_bunny, type::text AS type, count(*)::int AS count, coalesce(sum("sizeBytes"), 0)::bigint AS bytes
      FROM media WHERE status NOT IN ('DELETED', 'PENDING') GROUP BY 1, 2`;
    return rows.map((r) => ({ host: r.on_bunny ? 'bunny' : 'r2', type: r.type === 'VIDEO' ? 'video' : 'image', count: r.count, bytes: Number(r.bytes) }));
  }

  async summary(now = new Date()): Promise<CostsDto> {
    const storage = await this.storage();
    const errors: string[] = [];
    const safe = async <T>(fn: () => Promise<T>): Promise<T | null> => {
      try {
        return await fn();
      } catch (e) {
        errors.push(e instanceof Error ? e.message : 'Bunny did not answer');
        return null;
      }
    };
    const w = monthWindow(now);
    const [billing, usage, views] = await Promise.all([
      this.bunny.billingConnected ? safe(() => this.bunny.billing()) : null,
      this.bunny.billingConnected && this.bunny.enabled ? safe(() => this.bunny.libraryUsage()) : null,
      this.bunny.enabled ? safe(() => this.bunny.libraryViews(w.start, now)) : null,
    ]);
    const bytes = (host: StorageRow['host']) => storage.filter((r) => r.host === host).reduce((a, r) => a + r.bytes, 0);
    const summary = computeCosts({
      now,
      budgetUsd: env.COSTS_MONTHLY_BUDGET_USD,
      r2Bytes: bytes('r2'),
      bunnyBytes: usage?.storageBytes ?? bytes('bunny'),
      bunnyEnabled: this.bunny.enabled,
      bunnyChargesUsd: billing?.thisMonthChargesUsd ?? null,
    });
    return {
      ...summary,
      storage,
      bunny: {
        enabled: this.bunny.enabled,
        billingConnected: this.bunny.billingConnected,
        thisMonthChargesUsd: billing?.thisMonthChargesUsd ?? null,
        balanceUsd: billing?.balanceUsd ?? null,
        trafficBytesThisMonth: usage?.trafficBytesThisMonth ?? billing?.bandwidthBytesThisMonth ?? null,
        storageBytes: usage?.storageBytes ?? null,
        videoCount: usage?.videoCount ?? null,
        viewsThisMonth: views,
        errors,
      },
      alerts: { thresholds: [50, 75, 90, 100], highestSentThisMonth: await this.highestAlertSent(summary.month) },
    };
  }

  /** The highest threshold already announced this month (alerts are stored as notifications). */
  private async highestAlertSent(month: string): Promise<number | null> {
    const sent = await this.prisma.notification.findMany({
      where: { type: 'SYSTEM', targetKind: 'system', data: { path: ['costAlertMonth'], equals: month } },
      select: { data: true },
    });
    const pcts = sent.map((n) => Number((n.data as Record<string, unknown>)?.costAlertPct)).filter((n) => Number.isFinite(n));
    return pcts.length ? Math.max(...pcts) : null;
  }

  /**
   * Notifies every administrator when spending reached a threshold not yet
   * announced this month. Only the highest new threshold is sent, so a jump
   * from 40 % to 95 % is one alert, not three. Returns the threshold sent.
   */
  async checkAlerts(now = new Date()): Promise<number | null> {
    if (env.COSTS_MONTHLY_BUDGET_USD <= 0) return null;
    const s = await this.summary(now);
    const top = s.thresholdsReached.at(-1);
    if (top === undefined || (s.alerts.highestSentThisMonth ?? 0) >= top) return null;
    const admins = await this.prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } });
    const text = `Media hosting costs reached ${top}% of this month's budget: $${s.monthToDateUsd.toFixed(2)} of $${s.budgetUsd.toFixed(2)} (projected $${s.projectedUsd.toFixed(2)} for the month). See Costs in the admin dashboard.`;
    for (const a of admins) {
      await this.notifications.notify({ userId: a.id, type: 'SYSTEM', text, target: { kind: 'system' }, data: { costAlertMonth: s.month, costAlertPct: top }, force: top >= 90 });
    }
    this.logger.warn(`Cost alert: ${top}% of the monthly media budget used`);
    return top;
  }

  @Cron('23 * * * *')
  async alertCron(): Promise<void> {
    const [lock] = await this.prisma.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_lock(7310004) AS locked`;
    if (!lock?.locked) return;
    try {
      await this.checkAlerts();
    } catch (e) {
      this.logger.warn(`Cost alert check failed (${e instanceof Error ? e.message : 'error'})`);
    } finally {
      await this.prisma.$queryRaw`SELECT pg_advisory_unlock(7310004)`;
    }
  }
}
