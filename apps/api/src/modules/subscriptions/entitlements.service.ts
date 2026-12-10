import { Injectable } from '@nestjs/common';
import { PrismaService, type Tx } from '../../common/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

type Db = Tx | PrismaService;

/** An auto-renewing subscription keeps access this long after its period ends, while the renewal charge is confirmed. */
export const RENEWAL_GRACE_MS = 6 * 3_600_000;

/**
 * Rows that currently give access to a creator's exclusive content:
 * paid up to a moment that has not passed. Status alone is never enough.
 */
export function activeSubscriptionWhere(now = new Date()): Prisma.SubscriptionWhereInput {
  return {
    OR: [
      { status: { in: ['ACTIVE', 'PAST_DUE'] }, currentPeriodEnd: { gt: now } },
      { status: 'ACTIVE', cancelAtPeriodEnd: false, currentPeriodEnd: { gt: new Date(now.getTime() - RENEWAL_GRACE_MS) } },
    ],
  };
}

export interface ViewerEntitlements {
  viewerId: string | null;
  /** Administrators and moderators may view exclusive content to moderate it. */
  isStaff: boolean;
  /** Creators (among those asked about) whose exclusive content the viewer has paid for. */
  subscribedTo: Set<string>;
  canView(authorId: string): boolean;
}

export interface PlanPriceDto {
  creatorId: string;
  priceMinor: number;
  currency: string;
  period: 'month';
}

/**
 * THE place that decides who may see subscribers-only content. Everything that
 * returns a post, its comments or its media asks here; nothing a client sends
 * is ever consulted.
 */
@Injectable()
export class EntitlementsService {
  constructor(private readonly prisma: PrismaService) {}

  /** One viewer against many creators: two queries for a whole page. */
  async forViewer(viewerId: string | null, creatorIds: Iterable<string>, db: Db = this.prisma): Promise<ViewerEntitlements> {
    const ids = [...new Set(creatorIds)].filter((id) => id !== viewerId);
    let isStaff = false;
    let subscribedTo = new Set<string>();
    if (viewerId && ids.length) {
      const [viewer, subs] = await Promise.all([
        db.user.findUnique({ where: { id: viewerId }, select: { role: true, status: true } }),
        db.subscription.findMany({ where: { subscriberId: viewerId, creatorId: { in: ids }, AND: [activeSubscriptionWhere()] }, select: { creatorId: true } }),
      ]);
      isStaff = viewer?.status === 'ACTIVE' && (viewer.role === 'ADMIN' || viewer.role === 'MODERATOR');
      subscribedTo = new Set(subs.map((s) => s.creatorId));
    }
    return { viewerId, isStaff, subscribedTo, canView: (authorId) => (viewerId !== null && authorId === viewerId) || isStaff || subscribedTo.has(authorId) };
  }

  async canView(viewerId: string | null, creatorId: string, db: Db = this.prisma): Promise<boolean> {
    return (await this.forViewer(viewerId, [creatorId], db)).canView(creatorId);
  }

  /** True when `subscriberId` has paid access to `creatorId` right now (no staff or self exception). */
  async isActiveSubscriber(subscriberId: string, creatorId: string, db: Db = this.prisma): Promise<boolean> {
    return (await db.subscription.count({ where: { subscriberId, creatorId, AND: [activeSubscriptionWhere()] } })) > 0;
  }

  /** Of these creators, the ones `subscriberId` has paid access to right now. */
  async activeSubscriptionsOf(subscriberId: string, creatorIds: string[], db: Db = this.prisma): Promise<Set<string>> {
    if (creatorIds.length === 0) return new Set();
    const rows = await db.subscription.findMany({ where: { subscriberId, creatorId: { in: creatorIds }, AND: [activeSubscriptionWhere()] }, select: { creatorId: true } });
    return new Set(rows.map((r) => r.creatorId));
  }

  /** Every creator the viewer has paid access to (used to narrow searches). */
  async subscribedCreatorIds(subscriberId: string, db: Db = this.prisma): Promise<string[]> {
    const rows = await db.subscription.findMany({ where: { subscriberId, AND: [activeSubscriptionWhere()] }, select: { creatorId: true }, take: 5000 });
    return rows.map((r) => r.creatorId);
  }

  /** Current price of each creator's plan, for creators who are accepting subscribers. */
  async planPrices(creatorIds: Iterable<string>, db: Db = this.prisma): Promise<Map<string, PlanPriceDto>> {
    const ids = [...new Set(creatorIds)];
    if (ids.length === 0) return new Map();
    const plans = await db.subscriptionPlan.findMany({ where: { creatorId: { in: ids }, enabled: true }, select: { creatorId: true, priceMinor: true, currency: true } });
    return new Map(plans.map((p) => [p.creatorId, { creatorId: p.creatorId, priceMinor: p.priceMinor, currency: p.currency, period: 'month' as const }]));
  }

  /** Does this creator currently accept subscribers? */
  async hasEnabledPlan(creatorId: string, db: Db = this.prisma): Promise<boolean> {
    return (await db.subscriptionPlan.count({ where: { creatorId, enabled: true } })) > 0;
  }
}
