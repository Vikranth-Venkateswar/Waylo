import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { createdAtCursorOf, createdAtCursorWhere, type Page, type PageQuery, toPage } from '../../common/http/pagination.js';
import { enumToApi } from '../../common/http/schemas.js';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import type { EarningSource, LedgerEntry, PaymentOrder } from '../../generated/prisma/client.js';
import { CreatorsService } from './creators.service.js';
import { reversalFor, type RevenueSource, splitEarning } from './money.js';
import { SettingsService } from './settings.service.js';

type Db = Tx | PrismaService;

export interface BalancesDto {
  currency: string;
  pendingMinor: number;
  availableMinor: number;
  paidOutMinor: number;
  /** Net earned so far (after commission, refunds and chargebacks), by source. */
  bySource: { subscriptions: number; ads: number; marketplace: number; adjustments: number };
  totalEarnedMinor: number;
}

export interface LedgerEntryDto {
  id: string;
  type: string;
  bucket: string;
  source: string;
  amountMinor: number;
  currency: string;
  grossMinor?: number;
  taxMinor?: number;
  commissionMinor?: number;
  /** Platform share in percent. */
  commissionPercent?: number;
  description: string;
  availableAt?: string;
  createdAt: string;
}

export function toLedgerEntryDto(e: LedgerEntry): LedgerEntryDto {
  const hasBreakdown = e.type === 'EARNING' || e.type === 'REFUND_REVERSAL' || e.type === 'CHARGEBACK_REVERSAL';
  return {
    id: e.id,
    type: enumToApi(e.type),
    bucket: enumToApi(e.bucket),
    source: enumToApi(e.source),
    amountMinor: e.amountMinor,
    currency: e.currency,
    grossMinor: hasBreakdown ? e.grossMinor : undefined,
    taxMinor: hasBreakdown ? e.taxMinor : undefined,
    commissionMinor: hasBreakdown ? e.commissionMinor : undefined,
    commissionPercent: e.commissionBps != null ? e.commissionBps / 100 : undefined,
    description: e.description,
    availableAt: e.availableAt?.toISOString(),
    createdAt: e.createdAt.toISOString(),
  };
}

/**
 * The creator earnings ledger. Rows are only ever inserted; a balance is the
 * sum of a creator's rows in a bucket. Every method that moves money takes
 * the caller's transaction, so the movement commits or rolls back with the
 * event that caused it, and a unique `dedupeKey` makes each movement happen
 * at most once.
 */
@Injectable()
export class LedgerService {
  private readonly logger = new Logger(LedgerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly creators: CreatorsService,
    private readonly settings: SettingsService,
  ) {}

  /** Serialises money movements of one creator inside the current transaction. */
  async lock(tx: Tx, creatorId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ledger:${creatorId}`}, 0))`;
  }

  /**
   * Credits the creator's share of a paid order to their PENDING balance.
   * The commission rate comes from the creator's programme unless the caller
   * passes the rate frozen in an accepted contract.
   */
  async recordEarning(
    tx: Tx,
    input: { order: PaymentOrder; source: RevenueSource; description: string; commission?: { bps: number; programmeId: string | null } },
  ): Promise<LedgerEntry> {
    const { order, source } = input;
    if (!order.creatorId) throw new Error('recordEarning: the order has no creator');
    const dedupeKey = `earning:${order.id}`;
    const existing = await tx.ledgerEntry.findUnique({ where: { dedupeKey } });
    if (existing) return existing;

    const rate = input.commission ?? (await this.creators.platformBps(order.creatorId, source, tx));
    const split = splitEarning({ grossMinor: order.amountMinor, taxMinor: order.taxMinor, feeMinor: order.feeMinor, commissionBps: rate.bps });
    const holdDays = await this.settings.get('earnings.holdDays', tx);
    return tx.ledgerEntry.create({
      data: {
        creatorId: order.creatorId,
        type: 'EARNING',
        bucket: 'PENDING',
        source,
        amountMinor: split.creatorMinor,
        currency: order.currency,
        grossMinor: split.grossMinor,
        taxMinor: split.taxMinor,
        feeMinor: split.feeMinor,
        commissionMinor: split.commissionMinor,
        commissionBps: split.commissionBps,
        programmeId: rate.programmeId,
        paymentOrderId: order.id,
        availableAt: new Date(Date.now() + holdDays * 86_400_000),
        dedupeKey,
        description: input.description,
      },
    });
  }

  /**
   * Takes back the creator's share of a refunded or charged-back amount.
   * `order.refundedMinor` must still hold the amount refunded BEFORE this refund.
   * Returns null when the order produced no earning.
   */
  async reverseForOrder(tx: Tx, input: { order: PaymentOrder; refundMinor: number; kind: 'REFUND_REVERSAL' | 'CHARGEBACK_REVERSAL'; dedupeKey: string; description: string }): Promise<LedgerEntry | null> {
    const { order, refundMinor } = input;
    const existing = await tx.ledgerEntry.findUnique({ where: { dedupeKey: input.dedupeKey } });
    if (existing) return existing;
    const earning = await tx.ledgerEntry.findUnique({ where: { dedupeKey: `earning:${order.id}` } });
    if (!earning) return null;
    await this.lock(tx, earning.creatorId);

    const previous = await tx.ledgerEntry.findMany({ where: { relatedEntryId: earning.id, type: { in: ['REFUND_REVERSAL', 'CHARGEBACK_REVERSAL'] } } });
    const alreadyReversed = -previous.reduce((s, r) => s + r.amountMinor, 0);
    const amount = reversalFor({
      orderAmountMinor: order.amountMinor,
      earningMinor: earning.amountMinor,
      alreadyReversedMinor: alreadyReversed,
      refundedBeforeMinor: order.refundedMinor,
      refundMinor,
    });
    const released = (await tx.ledgerEntry.count({ where: { relatedEntryId: earning.id, type: 'RELEASE' } })) > 0;
    const share = (n: number) => -Math.round((n * refundMinor) / order.amountMinor);
    return tx.ledgerEntry.create({
      data: {
        creatorId: earning.creatorId,
        type: input.kind,
        // Money already released is taken from the available balance, which may go negative until new earnings cover it.
        bucket: released ? 'AVAILABLE' : 'PENDING',
        source: earning.source,
        amountMinor: -amount,
        currency: earning.currency,
        grossMinor: -refundMinor,
        taxMinor: share(earning.taxMinor),
        commissionMinor: share(earning.commissionMinor),
        commissionBps: earning.commissionBps,
        programmeId: earning.programmeId,
        paymentOrderId: order.id,
        relatedEntryId: earning.id,
        dedupeKey: input.dedupeKey,
        description: input.description,
      },
    });
  }

  /** Moves earnings whose hold period is over from PENDING to AVAILABLE. Safe to run on every instance. */
  @Interval(5 * 60_000)
  async releaseDueCron(): Promise<void> {
    try {
      const n = await this.releaseDue();
      if (n > 0) this.logger.log(`released ${n} earning(s) to available balances`);
    } catch (e) {
      this.logger.warn(`release run failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async releaseDue(now = new Date(), limit = 500): Promise<number> {
    const due = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT e."id" FROM "ledger_entries" e
      WHERE e."type" = 'EARNING' AND e."bucket" = 'PENDING' AND e."availableAt" <= ${now}
        AND NOT EXISTS (SELECT 1 FROM "ledger_entries" r WHERE r."relatedEntryId" = e."id" AND r."type" = 'RELEASE')
      ORDER BY e."availableAt" LIMIT ${limit}`;
    let released = 0;
    for (const { id } of due) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const earning = await tx.ledgerEntry.findUniqueOrThrow({ where: { id } });
          await this.lock(tx, earning.creatorId);
          if (await tx.ledgerEntry.findUnique({ where: { dedupeKey: `release:${id}:out` } })) return;
          const reversals = await tx.ledgerEntry.aggregate({ where: { relatedEntryId: id, bucket: 'PENDING', type: { in: ['REFUND_REVERSAL', 'CHARGEBACK_REVERSAL'] } }, _sum: { amountMinor: true } });
          const amount = earning.amountMinor + (reversals._sum.amountMinor ?? 0);
          const common = { creatorId: earning.creatorId, type: 'RELEASE' as const, source: earning.source, currency: earning.currency, paymentOrderId: earning.paymentOrderId, relatedEntryId: id, description: 'Hold period over' };
          await tx.ledgerEntry.create({ data: { ...common, bucket: 'PENDING', amountMinor: -amount, dedupeKey: `release:${id}:out` } });
          await tx.ledgerEntry.create({ data: { ...common, bucket: 'AVAILABLE', amountMinor: amount, dedupeKey: `release:${id}:in` } });
          released++;
        });
      } catch (e) {
        this.logger.warn(`could not release earning ${id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return released;
  }

  /* ───────────── Payouts ───────────── */

  async availableMinor(creatorId: string, db: Db = this.prisma): Promise<number> {
    const r = await db.ledgerEntry.aggregate({ where: { creatorId, bucket: 'AVAILABLE' }, _sum: { amountMinor: true } });
    return r._sum.amountMinor ?? 0;
  }

  /** Reserves money for a payout request. Call `lock()` and check the balance first, in the same transaction. */
  async holdForPayout(tx: Tx, input: { creatorId: string; payoutRequestId: string; amountMinor: number }): Promise<void> {
    await tx.ledgerEntry.create({
      data: { creatorId: input.creatorId, type: 'PAYOUT_HOLD', bucket: 'AVAILABLE', source: 'PAYOUT', amountMinor: -input.amountMinor, payoutRequestId: input.payoutRequestId, dedupeKey: `payout:${input.payoutRequestId}:hold`, description: 'Withdrawal requested' },
    });
  }

  /** Returns reserved money after a payout was rejected, cancelled, failed or reversed by the bank. */
  async releasePayoutHold(tx: Tx, input: { creatorId: string; payoutRequestId: string; amountMinor: number; reason: string; attempt?: string }): Promise<void> {
    const dedupeKey = `payout:${input.payoutRequestId}:release${input.attempt ? `:${input.attempt}` : ''}`;
    if (await tx.ledgerEntry.findUnique({ where: { dedupeKey } })) return;
    await tx.ledgerEntry.create({
      data: { creatorId: input.creatorId, type: 'PAYOUT_RELEASE', bucket: 'AVAILABLE', source: 'PAYOUT', amountMinor: input.amountMinor, payoutRequestId: input.payoutRequestId, dedupeKey, description: input.reason },
    });
  }

  /** Records a payout the provider confirmed. `amountMinor` negative undoes it (bank reversal). */
  async recordPayoutPaid(tx: Tx, input: { creatorId: string; payoutRequestId: string; amountMinor: number; reversal?: boolean }): Promise<void> {
    const dedupeKey = `payout:${input.payoutRequestId}:${input.reversal ? 'unpaid' : 'paid'}`;
    if (await tx.ledgerEntry.findUnique({ where: { dedupeKey } })) return;
    await tx.ledgerEntry.create({
      data: { creatorId: input.creatorId, type: 'PAYOUT_PAID', bucket: 'PAID_OUT', source: 'PAYOUT', amountMinor: input.reversal ? -input.amountMinor : input.amountMinor, payoutRequestId: input.payoutRequestId, dedupeKey, description: input.reversal ? 'Payout reversed by the bank' : 'Payout completed' },
    });
  }

  /** A manual correction by an administrator. The caller writes the audit entry. */
  async adjust(tx: Tx, input: { creatorId: string; amountMinor: number; bucket: 'PENDING' | 'AVAILABLE'; reason: string; adminId: string; dedupeKey: string }): Promise<LedgerEntry> {
    await this.lock(tx, input.creatorId);
    return tx.ledgerEntry.create({
      data: { creatorId: input.creatorId, type: 'ADJUSTMENT', bucket: input.bucket, source: 'ADJUSTMENT', amountMinor: input.amountMinor, dedupeKey: input.dedupeKey, description: input.reason, createdById: input.adminId },
    });
  }

  /* ───────────── Reading ───────────── */

  async balances(creatorId: string, db: Db = this.prisma): Promise<BalancesDto> {
    const [byBucket, bySource] = await Promise.all([
      db.ledgerEntry.groupBy({ by: ['bucket'], where: { creatorId }, _sum: { amountMinor: true } }),
      db.ledgerEntry.groupBy({ by: ['source'], where: { creatorId, type: { in: ['EARNING', 'REFUND_REVERSAL', 'CHARGEBACK_REVERSAL', 'ADJUSTMENT'] } }, _sum: { amountMinor: true } }),
    ]);
    const bucket = (b: string) => byBucket.find((r) => r.bucket === b)?._sum.amountMinor ?? 0;
    const source = (s: EarningSource) => bySource.find((r) => r.source === s)?._sum.amountMinor ?? 0;
    const sources = {
      subscriptions: source('SUBSCRIPTION'),
      ads: source('ADS'),
      marketplace: source('MARKETPLACE'),
      adjustments: source('ADJUSTMENT'),
    };
    return {
      currency: 'INR',
      pendingMinor: bucket('PENDING'),
      availableMinor: bucket('AVAILABLE'),
      paidOutMinor: bucket('PAID_OUT'),
      bySource: sources,
      totalEarnedMinor: Object.values(sources).reduce((a, b) => a + b, 0),
    };
  }

  async entries(creatorId: string, page: PageQuery, filter: { source?: EarningSource } = {}): Promise<Page<LedgerEntryDto>> {
    const rows = await this.prisma.ledgerEntry.findMany({
      where: { creatorId, source: filter.source, ...createdAtCursorWhere(page.cursor) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
    });
    return toPage(rows, page.limit, createdAtCursorOf, toLedgerEntryDto);
  }
}
