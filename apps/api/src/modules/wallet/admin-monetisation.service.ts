import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { toUserSummary, type UserSummaryDto, userSummarySelect } from '../../common/dto/shared.js';
import { createdAtCursorOf, createdAtCursorWhere, decodeCursor, type Page, type PageQuery, toPage } from '../../common/http/pagination.js';
import { apiToEnum, enumToApi } from '../../common/http/schemas.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { type CommissionProgramme, type CreatorEligibility, type KycStatus, type PaymentPurpose, type PaymentStatus, type PayoutStatus, Prisma } from '../../generated/prisma/client.js';
import { type CommissionRatesDto, CreatorsService, toCommissionRates } from '../monetisation/creators.service.js';
import { type BalancesDto, LedgerService, toLedgerEntryDto } from '../monetisation/ledger.service.js';
import { financialYearOf } from '../monetisation/money.js';
import { PaymentsService, toPaymentOrderDto } from '../monetisation/payments.service.js';
import { SETTING_KEYS, SETTINGS, SettingsService } from '../monetisation/settings.service.js';
import { type KycDto, type PayoutDto, requestedAtCursorWhere, toKycDto, toPayoutDto } from './wallet.service.js';
import { maskGstin } from './pii.js';
import type { ProgrammeCreateInput, ProgrammeUpdateInput } from './wallet.schemas.js';

export interface ProgrammeDto {
  id: string;
  key: string;
  name: string;
  description: string;
  opensAt?: string;
  closesAt?: string;
  isFounding: boolean;
  isDefault: boolean;
  active: boolean;
  /** True while new creators approved now would join this programme. */
  enrolmentOpen: boolean;
  subscriptionPlatformBps: number;
  adsPlatformBps: number;
  creatorCount: number;
  rates: CommissionRatesDto;
}

function toProgrammeDto(p: CommissionProgramme & { _count?: { creators: number } }, now = new Date()): ProgrammeDto {
  return {
    id: p.id,
    key: p.key,
    name: p.name,
    description: p.description,
    opensAt: p.opensAt?.toISOString(),
    closesAt: p.closesAt?.toISOString(),
    isFounding: p.isFounding,
    isDefault: p.isDefault,
    active: p.active,
    enrolmentOpen: p.active && !p.isDefault && !!p.opensAt && !!p.closesAt && p.opensAt <= now && p.closesAt > now,
    subscriptionPlatformBps: p.subscriptionPlatformBps,
    adsPlatformBps: p.adsPlatformBps,
    creatorCount: p._count?.creators ?? 0,
    rates: toCommissionRates(p),
  };
}

const RATE_FIELDS = ['subscriptionPlatformBps', 'adsPlatformBps'] as const;
const programmeSnapshot = (p: CommissionProgramme) => ({
  name: p.name,
  opensAt: p.opensAt?.toISOString() ?? null,
  closesAt: p.closesAt?.toISOString() ?? null,
  isFounding: p.isFounding,
  isDefault: p.isDefault,
  active: p.active,
  ...Object.fromEntries(RATE_FIELDS.map((f) => [f, p[f]])),
});

export interface AdminCreatorDto {
  user: UserSummaryDto;
  eligibility: string;
  eligibilityNote?: string;
  programme?: { id: string; key: string; name: string; isFounding: boolean };
  joinedProgrammeAt?: string;
  approvedAt?: string;
  kycStatus: string;
  pendingMinor: number;
  availableMinor: number;
  paidOutMinor: number;
  appliedAt: string;
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  // Neutralise spreadsheet formulas and quote anything with separators.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Read models and programme / settings management behind `/admin/monetisation/**`. Controllers write the audit entries. */
@Injectable()
export class AdminMonetisationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly creators: CreatorsService,
    private readonly ledger: LedgerService,
    private readonly payments: PaymentsService,
    private readonly settings: SettingsService,
  ) {}

  /* ───────────── Overview ───────────── */

  async overview() {
    const [buckets, earned, payments, pendingCreators, pendingKyc, payoutQueue, subs] = await Promise.all([
      this.prisma.ledgerEntry.groupBy({ by: ['bucket'], _sum: { amountMinor: true } }),
      this.prisma.ledgerEntry.groupBy({ by: ['source'], where: { type: { in: ['EARNING', 'REFUND_REVERSAL', 'CHARGEBACK_REVERSAL'] } }, _sum: { amountMinor: true, grossMinor: true, taxMinor: true, commissionMinor: true, feeMinor: true } }),
      this.prisma.paymentOrder.groupBy({ by: ['status'], _count: { _all: true }, _sum: { amountMinor: true, refundedMinor: true } }),
      this.prisma.creatorProfile.count({ where: { eligibility: 'PENDING' } }),
      this.prisma.creatorProfile.count({ where: { kycStatus: 'PENDING' } }),
      this.prisma.payoutRequest.groupBy({ by: ['status'], where: { status: { in: ['REQUESTED', 'APPROVED', 'PROCESSING'] } }, _count: { _all: true }, _sum: { amountMinor: true } }),
      this.prisma.creatorProfile.count({ where: { eligibility: 'APPROVED' } }),
    ]);
    const bucket = (b: string) => buckets.find((r) => r.bucket === b)?._sum.amountMinor ?? 0;
    return {
      currency: 'INR',
      creatorBalances: { pendingMinor: bucket('PENDING'), availableMinor: bucket('AVAILABLE'), paidOutMinor: bucket('PAID_OUT') },
      /** Net of refunds and chargebacks. `platformNetMinor` = commission − gateway charges. */
      bySource: earned.map((r) => ({
        source: enumToApi(r.source),
        grossMinor: r._sum.grossMinor ?? 0,
        taxMinor: r._sum.taxMinor ?? 0,
        platformCommissionMinor: r._sum.commissionMinor ?? 0,
        gatewayFeesMinor: r._sum.feeMinor ?? 0,
        platformNetMinor: (r._sum.commissionMinor ?? 0) - (r._sum.feeMinor ?? 0),
        creatorEarningsMinor: r._sum.amountMinor ?? 0,
      })),
      payments: payments.map((r) => ({ status: enumToApi(r.status), count: r._count._all, amountMinor: r._sum.amountMinor ?? 0, refundedMinor: r._sum.refundedMinor ?? 0 })),
      queues: {
        creatorsAwaitingApproval: pendingCreators,
        kycAwaitingReview: pendingKyc,
        payouts: payoutQueue.map((r) => ({ status: enumToApi(r.status), count: r._count._all, amountMinor: r._sum.amountMinor ?? 0 })),
      },
      approvedCreators: subs,
      providers: { payments: this.payments.providerName },
    };
  }

  /* ───────────── Programmes ───────────── */

  async programmes(): Promise<ProgrammeDto[]> {
    const rows = await this.prisma.commissionProgramme.findMany({ orderBy: [{ isDefault: 'asc' }, { createdAt: 'asc' }], include: { _count: { select: { creators: true } } } });
    return rows.map((r) => toProgrammeDto(r));
  }

  private async programme(id: string): Promise<CommissionProgramme> {
    const p = await this.prisma.commissionProgramme.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Programme not found');
    return p;
  }

  private assertWindow(opensAt: Date | null | undefined, closesAt: Date | null | undefined): void {
    if (opensAt && closesAt && closesAt <= opensAt) throw new BadRequestException('closesAt must be after opensAt');
  }

  async createProgramme(input: ProgrammeCreateInput): Promise<{ programme: ProgrammeDto; snapshot: Record<string, unknown> }> {
    if (await this.prisma.commissionProgramme.findUnique({ where: { key: input.key } })) throw new ConflictException('A programme with this key already exists');
    const created = await this.prisma.$transaction(async (tx) => {
      // The unique "one default" index forbids two defaults even for an instant.
      if (input.isDefault) await tx.commissionProgramme.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      return tx.commissionProgramme.create({ data: { ...input, opensAt: input.opensAt ?? null, closesAt: input.closesAt ?? null } });
    });
    return { programme: toProgrammeDto(created), snapshot: programmeSnapshot(created) };
  }

  /**
   * Rates changed here apply to earnings recorded from now on. Ledger entries
   * already written keep the rate they were written with, and accepted brand
   * contracts keep the rate frozen in the contract.
   */
  async updateProgramme(id: string, input: ProgrammeUpdateInput): Promise<{ programme: ProgrammeDto; before: Record<string, unknown>; after: Record<string, unknown> }> {
    const before = await this.programme(id);
    this.assertWindow(input.opensAt === undefined ? before.opensAt : input.opensAt, input.closesAt === undefined ? before.closesAt : input.closesAt);
    if (input.active === false && (before.isDefault || input.isDefault)) throw new BadRequestException('The default programme cannot be deactivated');
    const updated = await this.prisma.$transaction(async (tx) => {
      if (input.isDefault && !before.isDefault) await tx.commissionProgramme.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      return tx.commissionProgramme.update({ where: { id }, data: { ...input, ...(input.isDefault ? { active: true } : {}) }, include: { _count: { select: { creators: true } } } });
    });
    return { programme: toProgrammeDto(updated), before: programmeSnapshot(before), after: programmeSnapshot(updated) };
  }

  /* ───────────── Settings ───────────── */

  async settingsList() {
    const [values, rows] = await Promise.all([this.settings.all(), this.prisma.platformSetting.findMany()]);
    const stored = new Map(rows.map((r) => [r.key, r]));
    return SETTING_KEYS.map((key) => ({
      key,
      value: values[key],
      default: SETTINGS[key].default,
      isDefault: !stored.has(key),
      type: typeof SETTINGS[key].default,
      updatedAt: stored.get(key)?.updatedAt.toISOString(),
    }));
  }

  /* ───────────── Creators ───────────── */

  async creatorsList(filter: { eligibility?: string; kyc?: string; programmeId?: string; q?: string }, page: PageQuery): Promise<Page<AdminCreatorDto>> {
    const c = decodeCursor<{ t: string; id: string }>(page.cursor);
    const cursorWhere: Prisma.CreatorProfileWhereInput = c ? { OR: [{ createdAt: { lt: new Date(c.t) } }, { createdAt: new Date(c.t), userId: { lt: c.id } }] } : {};
    const rows = await this.prisma.creatorProfile.findMany({
      where: {
        eligibility: filter.eligibility ? apiToEnum<CreatorEligibility>(filter.eligibility) : { not: 'NOT_APPLIED' },
        kycStatus: filter.kyc ? apiToEnum<KycStatus>(filter.kyc) : undefined,
        programmeId: filter.programmeId,
        user: filter.q ? { OR: [{ username: { contains: filter.q, mode: 'insensitive' } }, { name: { contains: filter.q, mode: 'insensitive' } }] } : undefined,
        ...cursorWhere,
      },
      orderBy: [{ createdAt: 'desc' }, { userId: 'desc' }],
      take: page.limit + 1,
      include: { user: { select: userSummarySelect }, programme: true },
    });
    const ids = rows.map((r) => r.userId);
    const sums = ids.length ? await this.prisma.ledgerEntry.groupBy({ by: ['creatorId', 'bucket'], where: { creatorId: { in: ids } }, _sum: { amountMinor: true } }) : [];
    const sum = (id: string, b: string) => sums.find((s) => s.creatorId === id && s.bucket === b)?._sum.amountMinor ?? 0;
    return toPage(
      rows,
      page.limit,
      (r) => ({ t: r.createdAt.toISOString(), id: r.userId }),
      (r) => ({
        user: toUserSummary(r.user),
        eligibility: enumToApi(r.eligibility),
        eligibilityNote: r.eligibilityNote ?? undefined,
        programme: r.programme ? { id: r.programme.id, key: r.programme.key, name: r.programme.name, isFounding: r.programme.isFounding } : undefined,
        joinedProgrammeAt: r.joinedProgrammeAt?.toISOString(),
        approvedAt: r.approvedAt?.toISOString(),
        kycStatus: enumToApi(r.kycStatus),
        pendingMinor: sum(r.userId, 'PENDING'),
        availableMinor: sum(r.userId, 'AVAILABLE'),
        paidOutMinor: sum(r.userId, 'PAID_OUT'),
        appliedAt: r.createdAt.toISOString(),
      }),
    );
  }

  async creatorDetail(userId: string): Promise<{ user: UserSummaryDto; eligibility: string; eligibilityNote?: string; approvedAt?: string; commission: CommissionRatesDto; commissionConfirmed: boolean; kyc: KycDto; balances: BalancesDto; openPayout?: PayoutDto }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: userSummarySelect });
    if (!user) throw new NotFoundException('User not found');
    const [profile, { programme, joinedAt }, balances, open] = await Promise.all([
      this.creators.profile(userId),
      this.creators.programmeOf(userId),
      this.ledger.balances(userId),
      this.prisma.payoutRequest.findFirst({ where: { creatorId: userId, status: { in: ['REQUESTED', 'APPROVED', 'PROCESSING'] } } }),
    ]);
    return {
      user: toUserSummary(user),
      eligibility: enumToApi(profile.eligibility),
      eligibilityNote: profile.eligibilityNote ?? undefined,
      approvedAt: profile.approvedAt?.toISOString(),
      commission: toCommissionRates(programme, joinedAt),
      commissionConfirmed: profile.programmeId !== null,
      kyc: toKycDto(profile),
      balances,
      openPayout: open ? toPayoutDto(open) : undefined,
    };
  }

  async requireUser(userId: string): Promise<void> {
    if (!(await this.prisma.user.count({ where: { id: userId } }))) throw new NotFoundException('User not found');
  }

  async creatorLedger(userId: string, page: PageQuery) {
    await this.requireUser(userId);
    return this.ledger.entries(userId, page);
  }

  /** A manual correction. The same idempotency key never writes twice. */
  async adjust(userId: string, adminId: string, input: { amountMinor: number; bucket: 'pending' | 'available'; reason: string; idempotencyKey: string }) {
    await this.requireUser(userId);
    const dedupeKey = `adjustment:${userId}:${input.idempotencyKey}`;
    const existing = await this.prisma.ledgerEntry.findUnique({ where: { dedupeKey } });
    if (existing) {
      if (existing.amountMinor !== input.amountMinor) throw new ConflictException('This idempotency key was already used for a different adjustment');
      return { entry: toLedgerEntryDto(existing), created: false };
    }
    try {
      const entry = await this.prisma.$transaction((tx) => this.ledger.adjust(tx, { creatorId: userId, amountMinor: input.amountMinor, bucket: input.bucket === 'pending' ? 'PENDING' : 'AVAILABLE', reason: input.reason, adminId, dedupeKey }));
      return { entry: toLedgerEntryDto(entry), created: true };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const raced = await this.prisma.ledgerEntry.findUniqueOrThrow({ where: { dedupeKey } });
        return { entry: toLedgerEntryDto(raced), created: false };
      }
      throw e;
    }
  }

  /* ───────────── Payouts ───────────── */

  async payoutsList(filter: { status?: string; creatorId?: string }, page: PageQuery) {
    const rows = await this.prisma.payoutRequest.findMany({
      where: { status: filter.status ? apiToEnum<PayoutStatus>(filter.status) : undefined, creatorId: filter.creatorId, ...requestedAtCursorWhere(page.cursor) },
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: { creator: { select: userSummarySelect }, transactions: { select: { utr: true, status: true } } },
    });
    return toPage(
      rows,
      page.limit,
      (r) => ({ t: r.requestedAt.toISOString(), id: r.id }),
      (r) => ({ ...toPayoutDto(r), creator: toUserSummary(r.creator), provider: r.provider ?? undefined }),
    );
  }

  async payoutDetail(id: string) {
    const r = await this.prisma.payoutRequest.findUnique({
      where: { id },
      include: { creator: { select: userSummarySelect }, transactions: { orderBy: { createdAt: 'asc' } }, ledgerEntries: { orderBy: { createdAt: 'asc' } } },
    });
    if (!r) throw new NotFoundException('Payout not found');
    const profile = await this.prisma.creatorProfile.findUnique({ where: { userId: r.creatorId } });
    return {
      ...toPayoutDto(r),
      creator: toUserSummary(r.creator),
      provider: r.provider ?? undefined,
      providerPayoutId: r.providerPayoutId ?? undefined,
      kyc: profile ? toKycDto(profile) : undefined,
      transactions: r.transactions.map((t) => ({ id: t.id, provider: t.provider, providerRef: t.providerRef ?? undefined, status: t.status, utr: t.utr ?? undefined, createdAt: t.createdAt.toISOString() })),
      ledger: r.ledgerEntries.map(toLedgerEntryDto),
    };
  }

  /* ───────────── Payments ───────────── */

  private adminPayment(o: Prisma.PaymentOrderGetPayload<{ include: { payer: { select: typeof userSummarySelect }; creator: { select: typeof userSummarySelect } } }>) {
    return { ...toPaymentOrderDto(o), payer: toUserSummary(o.payer), feeMinor: o.feeMinor, providerOrderId: o.providerOrderId ?? undefined, providerPaymentId: o.providerPaymentId ?? undefined, failureReason: o.failureReason ?? undefined };
  }

  async paymentsList(filter: { purpose?: string; status?: string; payerId?: string; creatorId?: string }, page: PageQuery) {
    const rows = await this.prisma.paymentOrder.findMany({
      where: {
        purpose: filter.purpose ? apiToEnum<PaymentPurpose>(filter.purpose) : undefined,
        status: filter.status ? apiToEnum<PaymentStatus>(filter.status) : undefined,
        payerId: filter.payerId,
        creatorId: filter.creatorId,
        ...createdAtCursorWhere(page.cursor),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: { payer: { select: userSummarySelect }, creator: { select: userSummarySelect } },
    });
    return toPage(rows, page.limit, createdAtCursorOf, (r) => this.adminPayment(r));
  }

  async paymentDetail(id: string) {
    const o = await this.prisma.paymentOrder.findUnique({
      where: { id },
      include: { payer: { select: userSummarySelect }, creator: { select: userSummarySelect }, refunds: { orderBy: { createdAt: 'asc' } }, ledgerEntries: { orderBy: { createdAt: 'asc' } } },
    });
    if (!o) throw new NotFoundException('Payment not found');
    return {
      ...this.adminPayment(o),
      refunds: o.refunds.map((r) => ({ id: r.id, amountMinor: r.amountMinor, reason: r.reason, status: enumToApi(r.status), providerRefundId: r.providerRefundId ?? undefined, createdAt: r.createdAt.toISOString(), processedAt: r.processedAt?.toISOString() })),
      ledger: o.ledgerEntries.map(toLedgerEntryDto),
    };
  }

  async refund(orderId: string, adminId: string, input: { amountMinor?: number; reason: string }) {
    const refund = await this.payments.refund({ orderId, amountMinor: input.amountMinor, reason: input.reason, requestedById: adminId });
    return { refund: { id: refund.id, amountMinor: refund.amountMinor, status: enumToApi(refund.status), reason: refund.reason }, payment: await this.paymentDetail(orderId) };
  }

  async webhookEvents(filter: { outcome?: string; type?: string }, page: PageQuery) {
    const c = decodeCursor<{ t: string; id: string }>(page.cursor);
    const rows = await this.prisma.paymentWebhookEvent.findMany({
      where: {
        outcome: filter.outcome,
        type: filter.type ? { contains: filter.type } : undefined,
        ...(c ? { OR: [{ receivedAt: { lt: new Date(c.t) } }, { receivedAt: new Date(c.t), id: { lt: c.id } }] } : {}),
      },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
    });
    return toPage(
      rows,
      page.limit,
      (r) => ({ t: r.receivedAt.toISOString(), id: r.id }),
      (r) => ({ id: r.id, provider: r.provider, eventId: r.eventId, type: r.type, outcome: r.outcome, payload: r.payload, receivedAt: r.receivedAt.toISOString() }),
    );
  }

  /* ───────────── Suspicious activity ───────────── */

  /** Signals computed from real records; each is a prompt for a human to look, not a verdict. */
  async suspicious(days: number, rapidCount: number) {
    const since = new Date(Date.now() - days * 86_400_000);
    const holdDays = await this.settings.get('earnings.holdDays');
    const include = { payer: { select: userSummarySelect }, creator: { select: userSummarySelect } } as const;
    const [disputed, mismatched, rapid, payoutBursts] = await Promise.all([
      this.prisma.paymentOrder.findMany({ where: { status: { in: ['CHARGEBACK', 'DISPUTED'] }, updatedAt: { gte: since } }, orderBy: { updatedAt: 'desc' }, take: 100, include }),
      this.prisma.paymentOrder.findMany({ where: { status: 'FAILED', failureReason: { contains: 'does not match' }, updatedAt: { gte: since } }, orderBy: { updatedAt: 'desc' }, take: 100, include }),
      // Many paid orders from one payer to one creator inside any single hour.
      this.prisma.$queryRaw<{ payerId: string; creatorId: string; hour: Date; count: number; amountMinor: number }[]>`
        SELECT "payerId", "creatorId", date_trunc('hour', "paidAt") AS "hour", COUNT(*)::int AS "count", SUM("amountMinor")::int AS "amountMinor"
        FROM "payment_orders"
        WHERE "paidAt" >= ${since} AND "creatorId" IS NOT NULL AND "status" NOT IN ('CREATED', 'FAILED')
        GROUP BY 1, 2, 3 HAVING COUNT(*) >= ${rapidCount}
        ORDER BY "count" DESC LIMIT 100`,
      // A withdrawal whose money came almost entirely from one or two payers shortly before it became withdrawable.
      this.prisma.$queryRaw<{ payoutId: string; creatorId: string; amountMinor: number; status: string; requestedAt: Date; burstMinor: number; payers: number }[]>`
        SELECT p."id" AS "payoutId", p."creatorId", p."amountMinor", p."status"::text AS "status", p."requestedAt",
               COALESCE(SUM(e."amountMinor"), 0)::int AS "burstMinor", COUNT(DISTINCT o."payerId")::int AS "payers"
        FROM "payout_requests" p
        JOIN "ledger_entries" e ON e."creatorId" = p."creatorId" AND e."type" = 'EARNING'
             AND e."createdAt" BETWEEN p."requestedAt" - make_interval(days => ${holdDays + 3}) AND p."requestedAt"
        JOIN "payment_orders" o ON o."id" = e."paymentOrderId"
        WHERE p."requestedAt" >= ${since}
        GROUP BY p."id"
        HAVING COUNT(DISTINCT o."payerId") <= 2 AND COALESCE(SUM(e."amountMinor"), 0) * 10 >= p."amountMinor" * 8
        ORDER BY p."requestedAt" DESC LIMIT 100`,
    ]);
    const userIds = [...new Set([...rapid.flatMap((r) => [r.payerId, r.creatorId]), ...payoutBursts.map((r) => r.creatorId)])];
    const users = userIds.length ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: userSummarySelect }) : [];
    const summary = (id: string) => {
      const u = users.find((x) => x.id === id);
      return u ? toUserSummary(u) : undefined;
    };
    return {
      windowDays: days,
      disputesAndChargebacks: disputed.map((o) => this.adminPayment(o)),
      amountMismatches: mismatched.map((o) => this.adminPayment(o)),
      rapidPayments: rapid.map((r) => ({ payer: summary(r.payerId), creator: summary(r.creatorId), hour: r.hour.toISOString(), count: r.count, amountMinor: r.amountMinor })),
      payoutsAfterConcentratedEarnings: payoutBursts.map((r) => ({ payoutId: r.payoutId, creator: summary(r.creatorId), amountMinor: r.amountMinor, status: enumToApi(r.status), requestedAt: r.requestedAt.toISOString(), recentEarningsMinor: r.burstMinor, distinctPayers: r.payers })),
    };
  }

  /* ───────────── Tax / payout report ───────────── */

  /** Paid payouts per creator for one Indian financial year (the year the withdrawal was requested in). */
  async taxReport(financialYear = financialYearOf(new Date())) {
    const grouped = await this.prisma.payoutRequest.groupBy({ by: ['creatorId'], where: { status: 'PAID', financialYear }, _sum: { amountMinor: true, tdsMinor: true, netMinor: true }, _count: { _all: true } });
    const ids = grouped.map((g) => g.creatorId);
    const [users, profiles] = ids.length
      ? await Promise.all([this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true, name: true } }), this.prisma.creatorProfile.findMany({ where: { userId: { in: ids } } })])
      : [[], []];
    const rows = grouped
      .map((g) => {
        const u = users.find((x) => x.id === g.creatorId);
        const p = profiles.find((x) => x.userId === g.creatorId);
        return {
          creatorId: g.creatorId,
          username: u?.username ?? '',
          name: u?.name ?? '',
          legalName: p?.legalName ?? '',
          panLast4: p?.panLast4 ?? '',
          gstin: maskGstin(p?.gstin ?? null) ?? '',
          payouts: g._count._all,
          grossPaidOutMinor: g._sum.amountMinor ?? 0,
          tdsMinor: g._sum.tdsMinor ?? 0,
          netPaidMinor: g._sum.netMinor ?? 0,
        };
      })
      .sort((a, b) => b.grossPaidOutMinor - a.grossPaidOutMinor);
    return { financialYear, currency: 'INR', rows };
  }

  taxReportCsv(report: Awaited<ReturnType<AdminMonetisationService['taxReport']>>): string {
    const header = ['financial_year', 'creator_id', 'username', 'name', 'legal_name', 'pan_last4', 'gstin', 'payouts', 'gross_paid_out_inr', 'tds_inr', 'net_paid_inr'];
    const inr = (minor: number) => (minor / 100).toFixed(2);
    const lines = report.rows.map((r) => [report.financialYear, r.creatorId, r.username, r.name, r.legalName, r.panLast4, r.gstin, r.payouts, inr(r.grossPaidOutMinor), inr(r.tdsMinor), inr(r.netPaidMinor)].map(csvCell).join(','));
    return [header.join(','), ...lines].join('\r\n') + '\r\n';
  }
}
